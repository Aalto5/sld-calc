/**
 * Cross-component UI state that is not persisted.
 */
import { createStore, useSelector } from '@tanstack/react-store'
import type { NexusView } from '~/domain/system'

/** The three main views; the router decides which one is shown (see routes/_app). */
export type MainView = 'unitboard' | 'checklist' | 'builder'

export interface UiState {
  /**
   * The last nexus view (legacy _currentViewMode). Switching to the builder keeps it, as in
   * legacy; a few domain rules depend on it (도우미 counts as done only in checklist view).
   */
  readonly nexusView: NexusView
}

export const uiStore = createStore<UiState>({ nexusView: 'unitboard' })

export function setNexusView(view: NexusView): void {
  if (uiStore.get().nexusView !== view) uiStore.setState((prev) => ({ ...prev, nexusView: view }))
}

export function useNexusView(): NexusView {
  return useSelector(uiStore, (state) => state.nexusView)
}
