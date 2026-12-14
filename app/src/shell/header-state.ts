/**
 * Open state of the header's two popups: #fontSizePopup (legacy toggleFontSizePopup /
 * closeFontSizePopup, nexus/app.js:2305–2318) and #independentWindowMenu (setIndependentMenuOpen,
 * 1864–1874). Kept outside the components because outside clicks, Escape and viewport changes
 * close them too.
 */
import { createStore, useSelector } from '@tanstack/react-store'

export interface HeaderState {
  readonly fontPopupOpen: boolean
  readonly windowMenuOpen: boolean
  /**
   * The materials window was opened (legacy updateBuildWindowButton toggled
   * #btnBuildStandalone.is-active only when opening, so it stays once set).
   */
  readonly nexusWindowOpened: boolean
}

export const INITIAL_HEADER_STATE: HeaderState = { fontPopupOpen: false, windowMenuOpen: false, nexusWindowOpened: false }

export const headerStore = createStore<HeaderState>(INITIAL_HEADER_STATE)

function patch(next: Partial<HeaderState>): void {
  const state = headerStore.get()
  if (Object.entries(next).every(([key, value]) => state[key as keyof HeaderState] === value)) return
  headerStore.setState((prev) => ({ ...prev, ...next }))
}

/** Legacy toggleFontSizePopup: does nothing while the trigger is not rendered (hidden on tablets and phones). */
export function toggleFontPopup(trigger: HTMLElement | null): void {
  if (!trigger || !trigger.getClientRects().length) return
  patch({ fontPopupOpen: !headerStore.get().fontPopupOpen })
}

/** Legacy closeFontSizePopup(restoreFocus): focus returns to the trigger only when it was open. */
export function closeFontPopup(restoreFocus = false): void {
  if (!headerStore.get().fontPopupOpen) return
  patch({ fontPopupOpen: false })
  if (restoreFocus) document.getElementById('btnFontSizePopup')?.focus()
}

export function setWindowMenuOpen(open: boolean): void {
  patch({ windowMenuOpen: open })
}

export function markNexusWindowOpened(): void {
  patch({ nexusWindowOpened: true })
}

export function useHeaderState<T>(selector: (state: HeaderState) => T): T {
  return useSelector(headerStore, selector)
}
