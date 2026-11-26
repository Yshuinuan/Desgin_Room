/** 选择 store：元素选择集与容器选择集（R13、§7.2）。 */

import { create } from 'zustand';

export interface SelectionState {
  elementIds: string[];
  containerIds: string[];
}

export const useSelectionStore = create<SelectionState>(() => ({
  elementIds: [],
  containerIds: [],
}));

function unique(ids: readonly string[]): string[] {
  return [...new Set(ids.filter((id) => typeof id === 'string' && id.length > 0))];
}

export const selectionActions = {
  setElements(ids: readonly string[]): void {
    useSelectionStore.setState({ elementIds: unique(ids) });
  },
  addElements(ids: readonly string[]): void {
    useSelectionStore.setState((state) => ({ elementIds: unique([...state.elementIds, ...ids]) }));
  },
  toggleElement(id: string): void {
    useSelectionStore.setState((state) => ({
      elementIds: state.elementIds.includes(id)
        ? state.elementIds.filter((elementId) => elementId !== id)
        : [...state.elementIds, id],
    }));
  },
  selectAllElements(ids: readonly string[]): void {
    useSelectionStore.setState({ elementIds: unique(ids) });
  },
  clearElements(): void {
    useSelectionStore.setState({ elementIds: [] });
  },
  setContainers(ids: readonly string[]): void {
    useSelectionStore.setState({ containerIds: unique(ids) });
  },
  addContainers(ids: readonly string[]): void {
    useSelectionStore.setState((state) => ({
      containerIds: unique([...state.containerIds, ...ids]),
    }));
  },
  toggleContainer(id: string): void {
    useSelectionStore.setState((state) => ({
      containerIds: state.containerIds.includes(id)
        ? state.containerIds.filter((containerId) => containerId !== id)
        : [...state.containerIds, id],
    }));
  },
  clearContainers(): void {
    useSelectionStore.setState({ containerIds: [] });
  },
  clearAll(): void {
    useSelectionStore.setState({ elementIds: [], containerIds: [] });
  },
};

export function useSelection(): SelectionState & typeof selectionActions {
  const state = useSelectionStore();
  return { ...state, ...selectionActions };
}
