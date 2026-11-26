/** 渲染层 store 统一出口；P1–P5 从这里取，不直接引用具体文件路径以外的实现。 */

export { characterActions, resetCharacterStoreForTests, useCanRedo, useCanUndo, useCharacterDoc, useCharacterLoadError, useCharacterMeta, useCharacterStatus, useSaveStatus, useCharacterStore } from './characterStore';
export type { CharacterSaveState, CharacterStatus } from './characterStore';
export { termActions, useTerms, useTermStatus, useTermStore } from './termStore';
export type { TermStoreStatus } from './termStore';
export {
  canvasToLocal,
  canvasToScreen,
  localToCanvas,
  screenToCanvas,
  useViewport,
  useViewportStore,
  viewportActions,
} from './viewportStore';
export type { HostRect, ViewportApi, ViewportState } from './viewportStore';
export { selectionActions, useSelection, useSelectionStore } from './selectionStore';
export type { SelectionState } from './selectionStore';
export { useWorkspaceMode, useWorkspaceModeStore, workspaceModeActions } from './workspaceModeStore';
export type { WorkspaceMode, WorkspaceModeApi } from './workspaceModeStore';
export {
  closeContextMenu,
  closeDrawer,
  confirm,
  openContextMenu,
  openDrawer,
  toast,
  uiActions,
  useUIStore,
} from './uiStore';
export type {
  ConfirmOptions,
  ConfirmState,
  ContextMenuEntry,
  ContextMenuState,
  DrawerState,
  ToastItem,
  ToastTone,
  UIState,
} from './uiStore';
export { getQws, hasQws, unwrap, RendererApiError } from './api';
export {
  importImageBlob,
  importImageFile,
  measureImageSize,
  pickAndImportImages,
} from './imageImport';
