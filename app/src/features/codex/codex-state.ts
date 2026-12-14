/**
 * Local UI state of the unit codex, shared by its parts: which tab is shown (legacy
 * _activeTabIdx and _unitboardCollection) and the search input value. Not persisted, as in
 * legacy; the panel stays mounted across views, so the tab survives a view switch.
 */
import { createStore, useSelector, type Store } from '@tanstack/react-store'
import { createContext, createElement, useContext, type ReactNode } from 'react'
import { CATEGORY_TABS, FAVORITES_COLLECTION } from '~/domain'

export type CodexCollection = typeof FAVORITES_COLLECTION

export interface CodexView {
  /** The favorites collection is shown (legacy _unitboardCollection === 'favorites'). */
  readonly collection: CodexCollection | null
  /** The category tab, kept while favorites are shown (legacy _activeTabIdx). */
  readonly index: number
}

export interface CodexUi {
  readonly view: Store<CodexView>
  /** The search input value (React owns it; legacy cleared it from processCommand). */
  readonly search: Store<string>
}

export function createCodexUi(initial: Partial<CodexView> = {}): CodexUi {
  return {
    view: createStore<CodexView>({ collection: null, index: 0, ...initial }),
    search: createStore(''),
  }
}

/** The key of the shown panel: a category key or FAVORITES_COLLECTION. */
export function viewKey(view: CodexView): string {
  return view.collection ?? CATEGORY_TABS[view.index]!.key
}

/** Legacy selectTab(idx): leaves favorites, clamps the index (parseInt, NaN → 0). */
export function selectCodexTab(ui: CodexUi, idx: number | string): void {
  const parsed = typeof idx === 'number' ? Math.trunc(idx) : parseInt(idx, 10)
  const index = Math.max(0, Math.min(parsed || 0, CATEGORY_TABS.length - 1))
  const prev = ui.view.get()
  if (prev.collection !== null || prev.index !== index) ui.view.setState(() => ({ collection: null, index }))
}

/** Legacy showUnitCollection: the favorites collection, keeping the category index. */
export function showFavorites(ui: CodexUi): void {
  const prev = ui.view.get()
  if (prev.collection !== FAVORITES_COLLECTION) ui.view.setState(() => ({ ...prev, collection: FAVORITES_COLLECTION }))
}

export function setSearchValue(ui: CodexUi, value: string): void {
  if (ui.search.get() !== value) ui.search.setState(() => value)
}

const CodexUiContext = createContext<CodexUi | null>(null)

export function CodexUiProvider({ ui, children }: { ui: CodexUi; children?: ReactNode }) {
  return createElement(CodexUiContext.Provider, { value: ui }, children)
}

export function useCodexUi(): CodexUi {
  const ui = useContext(CodexUiContext)
  if (!ui) throw new Error('useCodexUi outside <CodexUiProvider>')
  return ui
}

export function useCodexView(): CodexView {
  return useSelector(useCodexUi().view, (view) => view)
}

/** The shown panel's key (re-renders only when it changes). */
export function useCodexViewKey(): string {
  return useSelector(useCodexUi().view, viewKey)
}

export function useSearchValue(): string {
  return useSelector(useCodexUi().search, (value) => value)
}

/** Joins class names, skipping falsy ones. */
export function cx(...names: (string | false | null | undefined)[]): string {
  return names.filter(Boolean).join(' ')
}
