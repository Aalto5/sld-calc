/**
 * Cross-component UI state that is not persisted.
 */
import { createStore, useSelector, type Store } from '@tanstack/react-store'
import { DEFAULT_PRESET_GROUP } from '~/domain/presets'
import type { NexusView, UnitId } from '~/domain/system'

/** The three main views; the router decides which one is shown (see routes/_app). */
export type MainView = 'unitboard' | 'checklist' | 'builder'

/**
 * 'main': the main window, which persists. 'readonly': the /popout/materials window (legacy
 * standalone `NEXUS_WINDOW_MODE` 'nexus'), which never writes and follows the main window.
 */
export type WindowMode = 'main' | 'readonly'

/** The mode of this window, from its URL: any path segment `popout` is a pop-out. */
export function detectWindowMode(): WindowMode {
  if (typeof window === 'undefined') return 'main'
  return /\/popout(?:\/|$)/.test(window.location.pathname) ? 'readonly' : 'main'
}

export interface UiState {
  /**
   * The last nexus view (legacy _currentViewMode). Switching to the builder keeps it, as in
   * legacy; a few domain rules depend on it (도우미 counts as done only in checklist view).
   */
  readonly nexusView: NexusView
  /**
   * The checklist tracking highlight, 조합 추적 (legacy _currentHighlight): the unit whose
   * recipe tree the checklist highlights, or null. Operations whose result has
   * `clearHighlight` reset it (the nexus store does that).
   */
  readonly tracking: UnitId | null
  /** The 필요 재료 board shows every material (legacy _buildMaterialsExpanded, per window). */
  readonly materialsExpanded: boolean
  /**
   * The preset tab shown in the unit board (legacy _presetTab, not persisted). A name that is
   * not a preset group falls back to the first group when rendering, as in legacy.
   */
  readonly presetTab: string
}

export type UiStore = Store<UiState>

export const INITIAL_UI_STATE: UiState = {
  nexusView: 'unitboard',
  tracking: null,
  materialsExpanded: false,
  presetTab: DEFAULT_PRESET_GROUP,
}

/** A separate UI store (tests; the app uses `uiStore`). */
export function createUiStore(initial: Partial<UiState> = {}): UiStore {
  return createStore<UiState>({ ...INITIAL_UI_STATE, ...initial })
}

export const uiStore: UiStore = createUiStore()

function patch<K extends keyof UiState>(store: UiStore, key: K, value: UiState[K]): void {
  if (store.get()[key] !== value) store.setState((prev) => ({ ...prev, [key]: value }))
}

export function setNexusView(view: NexusView, store: UiStore = uiStore): void {
  patch(store, 'nexusView', view)
}

export function useNexusView(): NexusView {
  return useSelector(uiStore, (state) => state.nexusView)
}

/** Sets the tracked unit (null ends tracking). */
export function setTracking(uid: UnitId | null, store: UiStore = uiStore): void {
  patch(store, 'tracking', uid || null)
}

/**
 * Legacy toggleHighlight(uid): no uid, or the uid already tracked, ends tracking; any other
 * uid becomes the tracked one.
 */
export function toggleTracking(uid: UnitId | null | undefined, store: UiStore = uiStore): void {
  const current = store.get().tracking
  patch(store, 'tracking', !uid || current === uid ? null : uid)
}

/** Legacy toggleHighlight(null). */
export function clearTracking(store: UiStore = uiStore): void {
  patch(store, 'tracking', null)
}

export function useTracking(): UnitId | null {
  return useSelector(uiStore, (state) => state.tracking)
}

/** True while `uid` is the tracked unit (re-renders only when that answer changes). */
export function useIsTracking(uid: UnitId): boolean {
  return useSelector(uiStore, (state) => state.tracking === uid)
}

export function setMaterialsExpanded(expanded: boolean, store: UiStore = uiStore): void {
  patch(store, 'materialsExpanded', !!expanded)
}

/** The 전체재료 전환 / 핵심재료 전환 button (legacy toggleBuildMaterialMode). */
export function toggleMaterialsExpanded(store: UiStore = uiStore): void {
  patch(store, 'materialsExpanded', !store.get().materialsExpanded)
}

export function useMaterialsExpanded(): boolean {
  return useSelector(uiStore, (state) => state.materialsExpanded)
}

/** The preset tab buttons (legacy switchPresetTab). */
export function setPresetTab(tab: string, store: UiStore = uiStore): void {
  patch(store, 'presetTab', tab)
}

export function usePresetTab(): string {
  return useSelector(uiStore, (state) => state.presetTab)
}
