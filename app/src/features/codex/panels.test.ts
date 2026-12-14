import { describe, expect, it } from 'vitest'
import { CATEGORY_TABS, FAVORITES_COLLECTION, type Unit } from '~/domain'
import { createCodexUi, selectCodexTab, showFavorites, viewKey } from './codex-state'
import { INITIAL_PANELS, panelPageSize, toPages, updatePanels, type PanelInputs, type PanelsState } from './panels'

const [first, second] = CATEGORY_TABS.map((tab) => tab.key)
const unit = (name: string) => ({ name }) as unknown as Unit

function inputs(over: Partial<PanelInputs> = {}): PanelInputs {
  return { current: first!, tabIdx: 0, favorites: [], mobilePaging: false, tabletPaging: false, ...over }
}

function run(...steps: PanelInputs[]): PanelsState {
  return steps.reduce(updatePanels, INITIAL_PANELS)
}

describe('updatePanels', () => {
  it('renders only the shown panel', () => {
    const state = run(inputs())
    expect([...state.records.keys()]).toEqual([first])
    expect(state.records.get(first!)).toMatchObject({ rendered: '1', pageSize: 6, favorites: null })
  })

  it('keeps a hidden panel rendered and returns the same state for the same inputs', () => {
    const base = inputs()
    const state = run(base, inputs({ current: second!, tabIdx: 1 }))
    expect(state.records.get(first!)?.rendered).toBe('1')
    expect(state.records.get(second!)?.rendered).toBe('1')
    expect(updatePanels(state, { ...state.inputs! })).toBe(state)
  })

  it('marks the favorites panel stale on a favorite toggle, even when never shown', () => {
    const state = run(inputs({ favorites: [] }), inputs({ favorites: [unit('a')] }))
    expect(state.records.get(FAVORITES_COLLECTION)).toEqual({ rendered: '', pageSize: 0, favorites: null, tabIdx: 0 })
    expect(state.records.get(first!)?.rendered).toBe('1')
  })

  it('keeps stale favorites until the panel is shown again', () => {
    const before = [unit('a')]
    const after = [unit('a'), unit('b')]
    const shown = run(inputs({ current: FAVORITES_COLLECTION, favorites: before, tabIdx: 3 }))
    const hidden = updatePanels(shown, inputs({ favorites: before, tabIdx: 3 }))
    const toggled = updatePanels(hidden, inputs({ favorites: after, tabIdx: 3 }))
    expect(toggled.records.get(FAVORITES_COLLECTION)).toMatchObject({ rendered: '', favorites: before, pageSize: 2 })
    const again = updatePanels(toggled, inputs({ current: FAVORITES_COLLECTION, favorites: after, tabIdx: 3 }))
    expect(again.records.get(FAVORITES_COLLECTION)).toEqual({ rendered: '1', pageSize: 2, favorites: after, tabIdx: 3 })
  })

  it('re-renders a toggle inside the shown favorites panel at once', () => {
    const after = [unit('b')]
    const state = run(inputs({ current: FAVORITES_COLLECTION, favorites: [unit('a')] }), inputs({ current: FAVORITES_COLLECTION, favorites: after }))
    expect(state.records.get(FAVORITES_COLLECTION)).toMatchObject({ rendered: '1', favorites: after })
  })

  it('marks every rendered panel stale on a paging change and re-renders the shown one', () => {
    const state = run(inputs(), inputs({ current: second!, tabIdx: 1 }), inputs({ current: second!, tabIdx: 1, mobilePaging: true }))
    expect(state.records.get(first!)).toMatchObject({ rendered: '', pageSize: 6 })
    expect(state.records.get(second!)).toMatchObject({ rendered: '1', pageSize: 2 })
  })
})

describe('panelPageSize', () => {
  it('follows the legacy paging queries', () => {
    expect(panelPageSize(first!, inputs())).toBe(6)
    expect(panelPageSize(first!, inputs({ mobilePaging: true }))).toBe(2)
    expect(panelPageSize(FAVORITES_COLLECTION, inputs())).toBe(2)
    expect(panelPageSize(FAVORITES_COLLECTION, inputs({ tabletPaging: true }))).toBe(6)
    expect(panelPageSize(FAVORITES_COLLECTION, inputs({ mobilePaging: true, tabletPaging: true }))).toBe(2)
  })
})

describe('toPages', () => {
  it('chunks in order', () => {
    expect(toPages([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
    expect(toPages([], 6)).toEqual([])
  })
})

describe('codex view', () => {
  it('clamps tab indexes like legacy parseInt', () => {
    const ui = createCodexUi()
    selectCodexTab(ui, '3')
    expect(ui.view.get()).toEqual({ collection: null, index: 3 })
    selectCodexTab(ui, 99)
    expect(ui.view.get().index).toBe(CATEGORY_TABS.length - 1)
    selectCodexTab(ui, 'x')
    expect(ui.view.get().index).toBe(0)
    selectCodexTab(ui, -2)
    expect(ui.view.get().index).toBe(0)
  })

  it('keeps the category index while favorites are shown', () => {
    const ui = createCodexUi({ index: 2 })
    showFavorites(ui)
    expect(viewKey(ui.view.get())).toBe(FAVORITES_COLLECTION)
    expect(ui.view.get().index).toBe(2)
    selectCodexTab(ui, 2)
    expect(viewKey(ui.view.get())).toBe(CATEGORY_TABS[2]!.key)
  })
})
