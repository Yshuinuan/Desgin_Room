/**
 * 画布元素层（P1）：四类元素的渲染、选择、移动、缩放、箭头绘制与吸附、
 * 框选、复制粘贴、删除、层级、快捷键、拖入 / 粘贴图片、?focus 定位。
 *
 * 交互设计：
 * - 指针事件统一在层根节点委派，元素视图用 React.memo 只按数据重渲染；
 * - 拖动 / 缩放期间只算预览补丁，不写 store；松手才 commit 一次（撤销粒度）；
 * - 划分态只读：只允许单击 / Shift 多选，不渲染把手、不响应拖动与快捷键。
 */

import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent as ReactDragEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useSearchParams } from 'react-router-dom';

import { CONTAINER_COLORS } from '../../../shared/constants';
import { elementBounds, elementCenter } from '../../../shared/domain';
import type { Bounds, CanvasElement, Point } from '../../../shared/types';
import {
  characterActions,
  useCharacterDoc,
  useCharacterMeta,
  useCharacterStore,
} from '../../stores/characterStore';
import { selectionActions, useSelectionStore } from '../../stores/selectionStore';
import { useTerms } from '../../stores/termStore';
import { useUIStore, toast, openContextMenu, type ContextMenuEntry } from '../../stores/uiStore';
import { useViewportStore, screenToCanvas, viewportActions } from '../../stores/viewportStore';
import type { WorkspaceMode } from '../../stores/workspaceModeStore';
import { useTermKindCatalog } from '../terms/useTermKindCatalog';
import { TermPickerDialog } from '../terms/TermPickerDialog';
import { CanvasErrorBoundary } from './CanvasErrorBoundary';
import { ArrowLabelEditor, TextEditor } from './InlineEditors';
import { ImageLightbox } from './ImageLightbox';
import {
  ALL_RESIZE_HANDLES,
  ARROW_HIT_SCREEN_PX,
  DEFAULT_ARROW_COLOR_INDEX,
  DEFAULT_ARROW_STROKE_WIDTH,
  SNAP_SCREEN_PX,
  TEXT_RESIZE_HANDLES,
  applyPatches,
  arrowHeadMetrics,
  arrowHeadPoints,
  expandMoveIdsForTermCards,
  findMarqueeSelection,
  findSnapTarget,
  movePatches,
  pointsEqual,
  rectFromPoints,
  resizeBounds,
  settleArrowBindingsAfterMove,
  type ElementPatchMap,
  type ResizeHandle,
  type SnapResult,
} from './geometry';
import {
  ArrowElementView,
  ImageElementView,
  SelectionOverlay,
  TermCardElementView,
  TextElementView,
} from './ElementViews';
import { canvasUiActions, useCanvasUiStore } from './canvasUi';
import {
  addArrow,
  addTermCard,
  applyArrowEndpoint,
  clearInternalClipboard,
  commitNewText,
  commitTextEdit,
  copySelection,
  deleteSelection,
  ensureTermsLoaded,
  importCanvasFiles,
  layerOperation,
  moveElements,
  pasteCanvasImage,
  pasteElements,
  resizeElement,
  selectAllElements,
  setArrowLabel,
} from './commands';
import { measureTextBlock } from './textMeasure';
import './canvas.css';

const MAX_ELEMENTS_HINT = 500;
const MOVE_THRESHOLD_SCREEN = 3;
const MARQUEE_THRESHOLD_SCREEN = 3;
const ARROW_MIN_SCREEN = 4;
const EMPTY_ELEMENTS: CanvasElement[] = [];

/* ------------------------------------------------------------------ */
/* 交互状态                                                            */
/* ------------------------------------------------------------------ */

interface MoveInteraction {
  kind: 'move';
  pointerId: number;
  start: Point;
  elementIds: string[];
  primaryId: string;
  dx: number;
  dy: number;
  moved: boolean;
  collapseOnClick: boolean;
  doubleClickCandidate: boolean;
}

interface ResizeInteraction {
  kind: 'resize';
  pointerId: number;
  elementId: string;
  handle: ResizeHandle;
  start: Point;
  original: Bounds;
  current: Bounds;
  moved: boolean;
}

interface MarqueeInteraction {
  kind: 'marquee';
  pointerId: number;
  start: Point;
  current: Point;
  additive: boolean;
  moved: boolean;
}

interface DrawArrowInteraction {
  kind: 'drawArrow';
  pointerId: number;
  start: Point;
  startSnap: SnapResult | null;
  current: Point;
  snap: SnapResult | null;
}

interface ArrowEndpointInteraction {
  kind: 'arrowEndpoint';
  pointerId: number;
  elementId: string;
  side: 'start' | 'end';
  original: Point;
  current: Point;
  snap: SnapResult | null;
  moved: boolean;
}

type Interaction =
  | MoveInteraction
  | ResizeInteraction
  | MarqueeInteraction
  | DrawArrowInteraction
  | ArrowEndpointInteraction;

/* ------------------------------------------------------------------ */
/* 事件目标辅助                                                        */
/* ------------------------------------------------------------------ */

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return target.closest('[contenteditable="true"]') !== null;
}

function closestElementId(target: EventTarget | null): string | null {
  if (!(target instanceof Element)) return null;
  const element = target.closest<HTMLElement>('[data-element-id]');
  return element?.dataset.elementId ?? null;
}

interface HandleTarget {
  handle: string;
  elementId: string;
  side: string | null;
}

function closestHandle(target: EventTarget | null): HandleTarget | null {
  if (!(target instanceof Element)) return null;
  const element = target.closest<HTMLElement>('[data-canvas-handle]');
  if (!element) return null;
  const handle = element.dataset.canvasHandle;
  const elementId = element.dataset.elementId;
  if (!handle || !elementId) return null;
  return { handle, elementId, side: element.dataset.handleSide ?? null };
}

/**
 * P1b R8：弹层 / 内联编辑打开时，画布不能接管指针。
 *
 * TermPickerDialog / ImageLightbox 虽然 createPortal 到 body，React 合成事件仍沿
 * ElementLayer 的 React 树冒泡；若这里继续 preventDefault + setPointerCapture，
 * 弹窗按钮的 click 会被重定向到画布层，表现为「弹窗按钮都没反应」。
 */
function hasBlockingOverlay(): boolean {
  const ui = useCanvasUiStore.getState();
  if (
    ui.termPickerOpen ||
    ui.lightboxImageId ||
    ui.editingTextId ||
    ui.editingArrowId ||
    ui.draftText
  ) {
    return true;
  }
  const globalUi = useUIStore.getState();
  return Boolean(globalUi.confirm || globalUi.drawer || globalUi.contextMenu);
}

/* ------------------------------------------------------------------ */
/* 组件                                                                */
/* ------------------------------------------------------------------ */

export interface ElementLayerProps {
  mode: WorkspaceMode;
}

export function ElementLayer({ mode }: ElementLayerProps) {
  return (
    <CanvasErrorBoundary label="画布元素层">
      <CanvasElements mode={mode} />
    </CanvasErrorBoundary>
  );
}

const CanvasElements = memo(function CanvasElements({ mode }: ElementLayerProps) {
  const doc = useCharacterDoc();
  const meta = useCharacterMeta();
  const { kinds } = useTermKindCatalog();
  const characterId = useCharacterStore((state) => state.characterId);
  const selectedIds = useSelectionStore((state) => state.elementIds);
  const scale = useViewportStore((state) => state.scale);
  const offsetX = useViewportStore((state) => state.x);
  const offsetY = useViewportStore((state) => state.y);
  const hostRect = useViewportStore((state) => state.hostRect);
  const terms = useTerms();
  const tool = useCanvasUiStore((state) => state.tool);
  const termPickerOpen = useCanvasUiStore((state) => state.termPickerOpen);
  const draftText = useCanvasUiStore((state) => state.draftText);
  const editingTextId = useCanvasUiStore((state) => state.editingTextId);
  const editingArrowId = useCanvasUiStore((state) => state.editingArrowId);
  const lightboxImageId = useCanvasUiStore((state) => state.lightboxImageId);

  const [searchParams] = useSearchParams();
  const focusParam = searchParams.get('focus');
  const urlMode: WorkspaceMode = searchParams.get('mode') === 'partition' ? 'partition' : 'canvas';

  const rootRef = useRef<HTMLDivElement>(null);
  const interactionRef = useRef<Interaction | null>(null);
  const [interaction, setInteraction] = useState<Interaction | null>(null);
  const warnedRef = useRef<string | null>(null);
  const appliedFocusRef = useRef<string | null>(null);
  const lastUpRef = useRef<{ elementId: string; at: number; x: number; y: number } | null>(null);

  const updateInteraction = useCallback((next: Interaction | null): void => {
    interactionRef.current = next;
    setInteraction(next);
  }, []);

  const cancelInteraction = useCallback((): void => {
    const active = interactionRef.current;
    const root = rootRef.current;
    if (active && root?.hasPointerCapture(active.pointerId)) {
      root.releasePointerCapture(active.pointerId);
    }
    updateInteraction(null);
  }, [updateInteraction]);

  /* ------------------------------- 派生数据 ------------------------------- */

  const elements = doc?.elements ?? EMPTY_ELEMENTS;
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const patches = useMemo<ElementPatchMap | null>(() => {
    if (!doc || !interaction) return null;
    switch (interaction.kind) {
      case 'move':
        return movePatches(doc.elements, interaction.elementIds, interaction.dx, interaction.dy);
      case 'resize':
        return new Map([[interaction.elementId, { ...interaction.current }]]);
      case 'arrowEndpoint': {
        const patch =
          interaction.side === 'start'
            ? {
                start: interaction.current,
                startElementId: interaction.snap?.elementId ?? null,
              }
            : {
                end: interaction.current,
                endElementId: interaction.snap?.elementId ?? null,
              };
        return new Map([[interaction.elementId, patch]]);
      }
      default:
        return null;
    }
  }, [doc, interaction]);

  const previewElements = useMemo(() => {
    if (!patches) return elements;
    const patched = applyPatches(elements, patches);
    // 整体拖动箭头时，预览也提前反映「端点离开被绑元素即解绑」，松手前后视觉一致。
    if (interaction?.kind === 'move') {
      return settleArrowBindingsAfterMove(patched, interaction.elementIds);
    }
    return patched;
  }, [elements, patches, interaction]);

  const selectedElements = useMemo(
    () => previewElements.filter((element) => selectedSet.has(element.id)),
    [previewElements, selectedSet],
  );

  const editingText = useMemo(() => {
    if (!editingTextId) return undefined;
    const element = previewElements.find((item) => item.id === editingTextId);
    return element?.type === 'text' ? element : undefined;
  }, [previewElements, editingTextId]);

  const editingArrow = useMemo(() => {
    if (!editingArrowId) return undefined;
    const element = previewElements.find((item) => item.id === editingArrowId);
    return element?.type === 'arrow' ? element : undefined;
  }, [previewElements, editingArrowId]);

  const lightboxElement = useMemo(() => {
    if (!lightboxImageId) return null;
    const element = elements.find((item) => item.id === lightboxImageId);
    return element?.type === 'image' ? element : null;
  }, [elements, lightboxImageId]);

  const surfaceStyle = useMemo<CSSProperties | null>(() => {
    if (mode !== 'canvas') return null;
    if (hostRect.width <= 0 || hostRect.height <= 0 || scale <= 0) return null;
    return {
      left: -offsetX / scale,
      top: -offsetY / scale,
      width: hostRect.width / scale,
      height: hostRect.height / scale,
    };
  }, [mode, hostRect.width, hostRect.height, scale, offsetX, offsetY]);

  // 反向缩放的长度变量：把手 / 描边 / 标签输入保持屏幕尺寸，不随画布缩放变形。
  const safeScale = Math.max(scale, 0.01);
  const layerStyle = {
    '--qws-canvas-hairline': `${1 / safeScale}px`,
    '--qws-canvas-handle': `${8 / safeScale}px`,
    '--qws-canvas-hit': `${ARROW_HIT_SCREEN_PX / safeScale}px`,
    '--qws-canvas-endpoint': `${6 / safeScale}px`,
    '--qws-canvas-label-font': `${12 / safeScale}px`,
    '--qws-canvas-label-width': `${180 / safeScale}px`,
    '--qws-canvas-label-pad-y': `${2 / safeScale}px`,
    '--qws-canvas-label-pad-x': `${6 / safeScale}px`,
  } as CSSProperties;

  const snapThreshold = SNAP_SCREEN_PX / Math.max(scale, 0.01);

  /* ------------------------------- 副作用 -------------------------------- */

  // 词条列表：画布 / 检查器 / 词条卡都按 id 取词条（P3 也会 load，保持幂等）。
  useEffect(() => {
    ensureTermsLoaded();
  }, []);

  // 切换角色：清掉草稿 / 弹层 / 内部剪贴板，避免串角色。
  useEffect(() => {
    cancelInteraction();
    canvasUiActions.resetForCharacter();
    clearInternalClipboard();
  }, [characterId, cancelInteraction]);

  // 选择集收敛：撤销 / 删除后移除已不存在的元素；编辑中的元素被撤销时退出编辑。
  useEffect(() => {
    if (!doc) return;
    const ids = new Set(doc.elements.map((element) => element.id));
    const current = useSelectionStore.getState().elementIds;
    const filtered = current.filter((id) => ids.has(id));
    if (filtered.length !== current.length) selectionActions.setElements(filtered);
    const ui = useCanvasUiStore.getState();
    if (ui.editingTextId && !ids.has(ui.editingTextId)) canvasUiActions.endEditText();
    if (ui.editingArrowId && !ids.has(ui.editingArrowId)) canvasUiActions.endEditArrowLabel();
    if (ui.lightboxImageId && !ids.has(ui.lightboxImageId)) canvasUiActions.closeLightbox();
  }, [doc]);

  // 切到划分态：取消未完成的绘制 / 编辑（R9）。
  useEffect(() => {
    if (mode !== 'partition') return;
    cancelInteraction();
    canvasUiActions.resetForPartitionMode();
  }, [mode, cancelInteraction]);

  // 元素超过 500 个：轻提示一次（R13 / 01 §13）。
  useEffect(() => {
    if (!doc || !characterId) return;
    if (doc.elements.length > MAX_ELEMENTS_HINT && warnedRef.current !== characterId) {
      warnedRef.current = characterId;
      toast(
        `当前画布已有 ${doc.elements.length} 个元素，缩放和拖动可能变慢（不影响保存）`,
        'warning',
        5000,
      );
    }
  }, [doc, characterId]);

  // ?focus=<元素id>：选中并居中（R12）；同一 focus 只应用一次。
  useEffect(() => {
    if (!focusParam || !doc) return;
    // 从划分态切回画布态时先等模式落定，避免按旧的（有左树的）宿主宽度居中。
    if (mode !== urlMode) return;
    if (hostRect.width <= 0 || hostRect.height <= 0) return;
    if (appliedFocusRef.current === focusParam) return;
    const element = doc.elements.find((item) => item.id === focusParam);
    if (!element) return;
    appliedFocusRef.current = focusParam;
    // 直接量一次真实宿主矩形，避免 store 里的 hostRect 落后一帧。
    const host = rootRef.current?.closest('.qws-canvas-host');
    if (host instanceof HTMLElement) {
      const rect = host.getBoundingClientRect();
      viewportActions.setHostRect({
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
      });
    }
    selectionActions.setElements([element.id]);
    viewportActions.centerOn(elementCenter(element));
  }, [focusParam, doc, hostRect.width, hostRect.height, mode, urlMode]);

  // 画布态键盘：撤销 / 重做 / 全选 / 复制粘贴 / 删除 / 层级 / Esc。
  useEffect(() => {
    if (mode !== 'canvas') return;

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented) return;
      if (isTypingTarget(event.target)) return;

      if (event.key === 'Escape' && interactionRef.current) {
        event.preventDefault();
        cancelInteraction();
        return;
      }

      const ui = useCanvasUiStore.getState();
      const globalUi = useUIStore.getState();
      if (
        ui.termPickerOpen ||
        ui.lightboxImageId ||
        ui.editingTextId ||
        ui.editingArrowId ||
        ui.draftText ||
        globalUi.confirm ||
        globalUi.drawer ||
        globalUi.contextMenu
      ) {
        return;
      }

      const modifier = event.ctrlKey || event.metaKey;
      if (modifier && !event.altKey) {
        switch (event.code) {
          case 'KeyZ':
            event.preventDefault();
            if (event.shiftKey) characterActions.redo();
            else characterActions.undo();
            return;
          case 'KeyY':
            event.preventDefault();
            characterActions.redo();
            return;
          case 'KeyA':
            event.preventDefault();
            selectAllElements();
            return;
          case 'KeyC':
            event.preventDefault();
            copySelection();
            return;
          case 'KeyV':
            // 交给 paste 事件：优先粘贴剪贴板图片，否则粘贴画布内复制的元素。
            return;
          case 'BracketRight':
            event.preventDefault();
            layerOperation(event.shiftKey ? 'front' : 'up');
            return;
          case 'BracketLeft':
            event.preventDefault();
            layerOperation(event.shiftKey ? 'back' : 'down');
            return;
          default:
            return;
        }
      }

      if (event.key === 'Delete' || event.key === 'Backspace') {
        if (useSelectionStore.getState().elementIds.length > 0) {
          event.preventDefault();
          deleteSelection();
        }
        return;
      }

      if (event.key === 'Escape') {
        if (useCanvasUiStore.getState().tool === 'arrow') {
          event.preventDefault();
          canvasUiActions.setTool('select');
          return;
        }
        if (useSelectionStore.getState().elementIds.length > 0) {
          event.preventDefault();
          selectionActions.clearElements();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mode, cancelInteraction]);

  // 粘贴：优先剪贴板图片；没有图片时粘贴画布内复制的元素。
  useEffect(() => {
    if (mode !== 'canvas') return;
    const handlePaste = (event: ClipboardEvent): void => {
      if (isTypingTarget(document.activeElement)) return;
      const ui = useCanvasUiStore.getState();
      const globalUi = useUIStore.getState();
      if (
        ui.termPickerOpen ||
        ui.lightboxImageId ||
        ui.editingTextId ||
        ui.editingArrowId ||
        ui.draftText ||
        globalUi.confirm ||
        globalUi.drawer ||
        globalUi.contextMenu
      ) {
        return;
      }
      const data = event.clipboardData;
      if (!data) return;
      let imageFile: File | null = null;
      for (const item of Array.from(data.items)) {
        if (item.kind !== 'file' || !item.type.startsWith('image/')) continue;
        const file = item.getAsFile();
        if (file) {
          imageFile = file;
          break;
        }
      }
      if (!imageFile) {
        imageFile = Array.from(data.files).find((file) => file.type.startsWith('image/')) ?? null;
      }
      if (imageFile) {
        event.preventDefault();
        void pasteCanvasImage(imageFile, imageFile.name);
        return;
      }
      if (pasteElements()) event.preventDefault();
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [mode]);

  /* ------------------------------- 指针交互 ------------------------------- */

  const toCanvas = useCallback((event: { clientX: number; clientY: number }): Point => {
    return screenToCanvas({ x: event.clientX, y: event.clientY });
  }, []);

  const capturePointer = useCallback((event: ReactPointerEvent<HTMLDivElement>): void => {
    try {
      rootRef.current?.setPointerCapture(event.pointerId);
    } catch {
      /* 某些浏览器在 pointer 已释放时抛错，忽略即可 */
    }
  }, []);

  const activateElement = useCallback(
    (elementId: string): void => {
      const element = elements.find((item) => item.id === elementId);
      if (!element) return;
      selectionActions.setElements([element.id]);
      if (element.type === 'image') {
        canvasUiActions.openLightbox(element.id);
      } else if (element.type === 'text') {
        canvasUiActions.beginEditText(element.id);
      } else if (element.type === 'arrow') {
        canvasUiActions.beginEditArrowLabel(element.id);
      } else {
        ensureTermsLoaded();
      }
    },
    [elements],
  );

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    // R8：弹层 / 内联编辑打开时直接放行，不抢事件、不指针捕获。
    if (hasBlockingOverlay()) return;
    if (event.button !== 0) return;
    if (isTypingTarget(event.target)) return;

    const point = toCanvas(event);
    const elementId = closestElementId(event.target);

    if (mode === 'partition') {
      // 划分态：只读，但单击 / Shift 多选仍要更新选择 store，供 P2 使用。
      lastUpRef.current = null;
      if (!elementId) return;
      event.preventDefault();
      if (event.shiftKey) selectionActions.toggleElement(elementId);
      else selectionActions.setElements([elementId]);
      return;
    }

    if (tool === 'arrow') {
      lastUpRef.current = null;
      event.preventDefault();
      const startSnap = findSnapTarget(point, elements, snapThreshold);
      updateInteraction({
        kind: 'drawArrow',
        pointerId: event.pointerId,
        start: point,
        startSnap,
        current: point,
        snap: null,
      });
      capturePointer(event);
      return;
    }

    const handle = closestHandle(event.target);
    if (handle) {
      lastUpRef.current = null;
      const element = elements.find((item) => item.id === handle.elementId);
      if (element) {
        event.preventDefault();
        if (element.type === 'arrow' && (handle.handle === 'start' || handle.handle === 'end')) {
          const side = handle.handle;
          const original = side === 'start' ? element.start : element.end;
          updateInteraction({
            kind: 'arrowEndpoint',
            pointerId: event.pointerId,
            elementId: element.id,
            side,
            original,
            current: original,
            snap: null,
            moved: false,
          });
          capturePointer(event);
          return;
        }
        if (element.type !== 'arrow' && ALL_RESIZE_HANDLES.includes(handle.handle as ResizeHandle)) {
          const original = elementBounds(element);
          updateInteraction({
            kind: 'resize',
            pointerId: event.pointerId,
            elementId: element.id,
            handle: handle.handle as ResizeHandle,
            start: point,
            original,
            current: original,
            moved: false,
          });
          capturePointer(event);
          return;
        }
      }
    }

    if (elementId) {
      const now = performance.now();
      const lastUp = lastUpRef.current;
      const doubleClickCandidate =
        !event.shiftKey &&
        lastUp !== null &&
        lastUp.elementId === elementId &&
        now - lastUp.at <= 400 &&
        Math.hypot(event.clientX - lastUp.x, event.clientY - lastUp.y) <= 6;
      if (doubleClickCandidate) lastUpRef.current = null;
      event.preventDefault();
      const selected = useSelectionStore.getState().elementIds;
      if (event.shiftKey) {
        selectionActions.toggleElement(elementId);
        return;
      }
      const wasSelected = selected.includes(elementId);
      if (!wasSelected) selectionActions.setElements([elementId]);
      const ids = wasSelected ? selected : [elementId];
      // P1c R3：拖动词条卡时带上中心点落在卡内的文字；选择集本身不加入这些文字。
      const primary = elements.find((item) => item.id === elementId);
      const moveIds =
        primary?.type === 'termCard' ? expandMoveIdsForTermCards(elements, ids) : ids;
      updateInteraction({
        kind: 'move',
        pointerId: event.pointerId,
        start: point,
        elementIds: moveIds,
        primaryId: elementId,
        dx: 0,
        dy: 0,
        moved: false,
        collapseOnClick: wasSelected && selected.length > 1,
        doubleClickCandidate,
      });
      capturePointer(event);
      return;
    }

    lastUpRef.current = null;
    event.preventDefault();
    updateInteraction({
      kind: 'marquee',
      pointerId: event.pointerId,
      start: point,
      current: point,
      additive: event.shiftKey,
      moved: false,
    });
    capturePointer(event);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (hasBlockingOverlay()) {
      if (interactionRef.current) cancelInteraction();
      return;
    }
    const active = interactionRef.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const point = toCanvas(event);

    if (active.kind === 'move') {
      let dx = point.x - active.start.x;
      let dy = point.y - active.start.y;
      if (event.shiftKey) {
        if (Math.abs(dx) >= Math.abs(dy)) dy = 0;
        else dx = 0;
      }
      const moved =
        active.moved || Math.hypot(dx * scale, dy * scale) > MOVE_THRESHOLD_SCREEN;
      updateInteraction({ ...active, dx, dy, moved });
      return;
    }

    if (active.kind === 'resize') {
      const element = elements.find((item) => item.id === active.elementId);
      const delta = { x: point.x - active.start.x, y: point.y - active.start.y };
      let next: Bounds;
      if (element?.type === 'text') {
        const widthOnly = resizeBounds(active.original, active.handle, delta, { widthOnly: true });
        const measured = measureTextBlock(
          element.text,
          element.size,
          element.bold,
          widthOnly.width,
        );
        const x = active.handle.includes('w')
          ? active.original.x + active.original.width - measured.width
          : active.original.x;
        next = { x, y: active.original.y, width: measured.width, height: measured.height };
      } else {
        next = resizeBounds(active.original, active.handle, delta);
      }
      const moved =
        active.moved ||
        Math.abs(next.width - active.original.width) > 0.5 ||
        Math.abs(next.height - active.original.height) > 0.5;
      updateInteraction({ ...active, current: next, moved });
      return;
    }

    if (active.kind === 'marquee') {
      const moved =
        active.moved ||
        Math.hypot((point.x - active.start.x) * scale, (point.y - active.start.y) * scale) >
          MARQUEE_THRESHOLD_SCREEN;
      updateInteraction({ ...active, current: point, moved });
      return;
    }

    if (active.kind === 'drawArrow') {
      const snap = findSnapTarget(point, elements, snapThreshold);
      updateInteraction({ ...active, current: point, snap });
      return;
    }

    if (active.kind === 'arrowEndpoint') {
      const snap = findSnapTarget(point, elements, snapThreshold);
      const current = snap?.point ?? point;
      const moved =
        active.moved ||
        Math.hypot(
          (current.x - active.original.x) * scale,
          (current.y - active.original.y) * scale,
        ) > MOVE_THRESHOLD_SCREEN;
      updateInteraction({ ...active, current, snap, moved });
    }
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (hasBlockingOverlay()) {
      if (interactionRef.current) cancelInteraction();
      return;
    }
    const active = interactionRef.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const root = rootRef.current;
    if (root?.hasPointerCapture(event.pointerId)) root.releasePointerCapture(event.pointerId);
    updateInteraction(null);
    if (event.type === 'pointercancel') return;
    const point = toCanvas(event);

    if (active.kind === 'move') {
      if (active.moved) {
        lastUpRef.current = null;
        moveElements(active.elementIds, active.dx, active.dy);
      } else if (active.doubleClickCandidate) {
        lastUpRef.current = null;
        activateElement(active.primaryId);
      } else {
        if (active.collapseOnClick) selectionActions.setElements([active.primaryId]);
        lastUpRef.current = {
          elementId: active.primaryId,
          at: performance.now(),
          x: event.clientX,
          y: event.clientY,
        };
      }
      return;
    }

    if (active.kind === 'resize') {
      if (active.moved) resizeElement(active.elementId, active.current);
      return;
    }

    if (active.kind === 'marquee') {
      if (!active.moved) {
        if (!active.additive) selectionActions.clearElements();
        return;
      }
      const bounds = rectFromPoints(active.start, active.current ?? point);
      const hits = findMarqueeSelection(elements, bounds);
      if (active.additive) {
        const existing = useSelectionStore.getState().elementIds;
        selectionActions.setElements([...existing, ...hits]);
      } else {
        selectionActions.setElements(hits);
      }
      return;
    }

    if (active.kind === 'drawArrow') {
      const finalSnap = findSnapTarget(point, elements, snapThreshold);
      const start = active.startSnap?.point ?? active.start;
      const end = finalSnap?.point ?? point;
      if (Math.hypot((end.x - start.x) * scale, (end.y - start.y) * scale) < ARROW_MIN_SCREEN) {
        return;
      }
      addArrow(start, end, active.startSnap?.elementId ?? null, finalSnap?.elementId ?? null);
      return;
    }

    if (active.kind === 'arrowEndpoint') {
      if (!active.moved) return;
      const element = elements.find((item) => item.id === active.elementId);
      if (!element || element.type !== 'arrow') return;
      const originalPoint = active.side === 'start' ? element.start : element.end;
      const originalBinding =
        active.side === 'start' ? element.startElementId : element.endElementId;
      const finalSnap = findSnapTarget(point, elements, snapThreshold);
      const nextPoint = finalSnap?.point ?? point;
      const nextBinding = finalSnap?.elementId ?? null;
      if (pointsEqual(originalPoint, nextPoint) && originalBinding === nextBinding) return;
      applyArrowEndpoint(active.elementId, active.side, nextPoint, nextBinding);
    }
  };

  const handleContextMenu = (event: ReactMouseEvent<HTMLDivElement>): void => {
    if (hasBlockingOverlay()) return;
    if (mode !== 'canvas' || isTypingTarget(event.target)) return;
    event.preventDefault();
    const elementId = closestElementId(event.target);
    if (!elementId) return;
    const selected = useSelectionStore.getState().elementIds;
    if (!selected.includes(elementId)) selectionActions.setElements([elementId]);
    const items: ContextMenuEntry[] = [
      {
        id: 'layer-front',
        label: '置顶',
        shortcut: 'Ctrl+Shift+]',
        onSelect: () => layerOperation('front'),
      },
      {
        id: 'layer-up',
        label: '上移一层',
        shortcut: 'Ctrl+]',
        onSelect: () => layerOperation('up'),
      },
      {
        id: 'layer-down',
        label: '下移一层',
        shortcut: 'Ctrl+[',
        onSelect: () => layerOperation('down'),
      },
      {
        id: 'layer-back',
        label: '置底',
        shortcut: 'Ctrl+Shift+[',
        onSelect: () => layerOperation('back'),
      },
      { id: 'separator-1', separator: true },
      {
        id: 'copy',
        label: '复制',
        shortcut: 'Ctrl+C',
        onSelect: () => copySelection(),
      },
      {
        id: 'delete',
        label: '删除',
        shortcut: 'Delete',
        danger: true,
        onSelect: () => deleteSelection(),
      },
    ];
    openContextMenu(event.clientX, event.clientY, items);
  };

  const handleDragOver = (event: ReactDragEvent<HTMLDivElement>): void => {
    if (hasBlockingOverlay()) return;
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    if (mode === 'canvas') event.dataTransfer.dropEffect = 'copy';
  };

  const handleDrop = (event: ReactDragEvent<HTMLDivElement>): void => {
    if (hasBlockingOverlay()) return;
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    if (mode !== 'canvas') return;
    const files = Array.from(event.dataTransfer.files);
    if (files.length > 0) void importCanvasFiles(files);
  };

  /* ------------------------------- 渲染 ---------------------------------- */

  const marqueeBounds =
    interaction?.kind === 'marquee' && interaction.moved
      ? rectFromPoints(interaction.start, interaction.current)
      : null;

  const arrowPreview =
    interaction?.kind === 'drawArrow'
      ? {
          start: interaction.startSnap?.point ?? interaction.start,
          end: interaction.snap?.point ?? interaction.current,
        }
      : null;

  const singleSelected = selectedElements.length === 1 ? selectedElements[0] : null;
  const selectionHandles =
    singleSelected?.type === 'text' ? TEXT_RESIZE_HANDLES : ALL_RESIZE_HANDLES;

  return (
    <div
      ref={rootRef}
      className={`qws-canvas-layer${mode === 'partition' ? ' is-partition' : ''}${
        selectedElements.length > 1 ? ' is-multi-selection' : ''
      }`}
      style={layerStyle}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onContextMenu={handleContextMenu}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      {surfaceStyle && <div className="qws-canvas-surface" data-canvas-surface="1" style={surfaceStyle} />}

      {previewElements.map((element) => {
        const selected = selectedSet.has(element.id);
        if (element.type === 'image') {
          return (
            <ImageElementView
              key={element.id}
              element={element}
              characterId={characterId}
              terms={terms}
              selected={selected}
            />
          );
        }
        if (element.type === 'text') {
          return (
            <TextElementView
              key={element.id}
              element={element}
              characterId={characterId}
              terms={terms}
              selected={selected}
            />
          );
        }
        if (element.type === 'arrow') {
          return (
            <ArrowElementView
              key={element.id}
              element={element}
              characterId={characterId}
              terms={terms}
              selected={selected}
            />
          );
        }
        return (
          <TermCardElementView
            key={element.id}
            element={element}
            characterId={characterId}
            terms={terms}
            kinds={kinds}
            selected={selected}
          />
        );
      })}

      <SelectionOverlay elements={selectedElements} mode={mode} handles={selectionHandles} />

      {marqueeBounds && (
        <div
          className="qws-canvas-marquee"
          style={{
            left: marqueeBounds.x,
            top: marqueeBounds.y,
            width: marqueeBounds.width,
            height: marqueeBounds.height,
          }}
          aria-hidden="true"
        />
      )}

      {arrowPreview &&
        (() => {
          const metrics = arrowHeadMetrics(DEFAULT_ARROW_STROKE_WIDTH);
          const head = arrowHeadPoints(
            arrowPreview.start,
            arrowPreview.end,
            metrics.length,
            metrics.width,
          )
            .map((item) => `${item.x},${item.y}`)
            .join(' ');
          const radius = Math.max(1, 4 / Math.max(scale, 0.01));
          const color = CONTAINER_COLORS[DEFAULT_ARROW_COLOR_INDEX];
          return (
            <svg className="qws-canvas-arrow-preview" width={1} height={1} aria-hidden="true">
              <line
                x1={arrowPreview.start.x}
                y1={arrowPreview.start.y}
                x2={arrowPreview.end.x}
                y2={arrowPreview.end.y}
                style={{ stroke: color, strokeWidth: DEFAULT_ARROW_STROKE_WIDTH }}
              />
              {head && <polygon points={head} style={{ fill: color }} />}
              <rect
                x={arrowPreview.end.x - radius}
                y={arrowPreview.end.y - radius}
                width={radius * 2}
                height={radius * 2}
                transform={`rotate(45 ${arrowPreview.end.x} ${arrowPreview.end.y})`}
              />
            </svg>
          );
        })()}

      {draftText && (
        <TextEditor
          x={draftText.x}
          y={draftText.y}
          width={draftText.width}
          height={draftText.height}
          initialText={draftText.text}
          size={draftText.size}
          bold={draftText.bold}
          color={draftText.color}
          onCommit={commitNewText}
        />
      )}

      {editingText && (
        <TextEditor
          x={editingText.x}
          y={editingText.y}
          width={editingText.width}
          height={editingText.height}
          initialText={editingText.text}
          size={editingText.size}
          bold={editingText.bold}
          color={editingText.color}
          onCommit={(text) => commitTextEdit(editingText.id, text)}
        />
      )}

      {editingArrow && (
        <ArrowLabelEditor
          x={(editingArrow.start.x + editingArrow.end.x) / 2}
          y={(editingArrow.start.y + editingArrow.end.y) / 2}
          initialLabel={editingArrow.label}
          onCommit={(label) => setArrowLabel(editingArrow.id, label)}
          onCancel={() => canvasUiActions.endEditArrowLabel()}
        />
      )}

      <TermPickerDialog
        open={termPickerOpen}
        onOpenChange={(open) => {
          if (open) canvasUiActions.openTermPicker();
          else canvasUiActions.closeTermPicker();
        }}
        onPick={(termId) => {
          addTermCard(termId);
        }}
        defaultKindId={meta?.kindId}
      />

      {lightboxElement && characterId && (
        <ImageLightbox
          characterId={characterId}
          element={lightboxElement}
          onClose={() => canvasUiActions.closeLightbox()}
        />
      )}
    </div>
  );
});
