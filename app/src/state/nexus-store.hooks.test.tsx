// @vitest-environment happy-dom
/**
 * The store's hooks: each re-renders only when its own selection changes, and derived data
 * keeps its identity across unrelated changes.
 */
import { createStore } from '@tanstack/react-store'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { getCatalog } from '~/domain/data'
import { FINAL_GOAL_PRESET_GROUP } from '~/domain/presets'
import { FAVORITES_COLLECTION } from '~/domain/selection'
import type { LanguageState } from '~/i18n/language'
import {
  NexusStoreProvider,
  createNexusStore,
  useCartEssenceSummary,
  useCartQty,
  useCartUnits,
  useCategoryCounts,
  useFavorites,
  useFavoritesTab,
  useIsFavorite,
  useMaterialsBoard,
  useNexusContext,
  useNexusSnapshot,
  usePresetGroups,
  useRequirements,
  useTabAllSelected,
  useUnitQty,
  useUnitboardItems,
  type NexusStore,
} from './nexus-store'
import { createMemoryStorage } from './test-support'
import { createUiStore, setNexusView, setPresetTab, toggleMaterialsExpanded } from './ui'

const KOREAN: LanguageState = { lang: 'ko', requested: 'ko', dictionary: null, status: 'ready' }

function setup() {
  const store = createNexusStore({
    catalog: getCatalog(),
    storage: createMemoryStorage(),
    ui: createUiStore(),
    language: createStore(KOREAN),
    effects: { vibrate() {}, clearHighlight() {}, toast() {} },
  })
  const wrapper = ({ children }: { children: ReactNode }) => <NexusStoreProvider store={store}>{children}</NexusStoreProvider>
  return { store, wrapper }
}

/** Renders `hook`, counting renders. */
function track<T>(hook: () => T, wrapper: (props: { children: ReactNode }) => ReactNode) {
  const counter = { renders: 0 }
  const view = renderHook(
    () => {
      counter.renders++
      return hook()
    },
    { wrapper },
  )
  return { counter, view }
}

function run(store: NexusStore, fn: (actions: NexusStore['actions']) => unknown) {
  act(() => {
    fn(store.actions)
  })
}

describe('hooks re-render only on their own changes', () => {
  it('useUnitQty and useCartQty', () => {
    const { store, wrapper } = setup()
    const qty = track(() => useUnitQty('땅굴파괴자'), wrapper)
    const cart = track(() => useCartQty('땅굴파괴자'), wrapper)
    expect(qty.view.result.current).toBe(0)
    run(store, (a) => a.toggleUnit('땅굴파괴자'))
    run(store, (a) => a.setQty('땅굴파괴자', 4))
    expect(qty.view.result.current).toBe(4)
    expect(cart.view.result.current).toBe(4)
    const renders = qty.counter.renders
    run(store, (a) => a.toggleUnit('아몬'))
    run(store, (a) => a.toggleHideCompleted())
    run(store, (a) => a.toggleFavorite('땅굴파괴자'))
    expect(qty.counter.renders).toBe(renders)
    // The cart row stepper follows the shown tab.
    run(store, (a) => a.switchCartTab('paused'))
    expect(cart.view.result.current).toBe(0)
    expect(qty.counter.renders).toBe(renders)
  })

  it('useRequirements and useMaterialsBoard', () => {
    const { store, wrapper } = setup()
    const req = track(() => useRequirements(), wrapper)
    const board = track(() => useMaterialsBoard(), wrapper)
    run(store, (a) => a.toggleUnit('아몬'))
    expect(req.view.result.current).toBe(store.select.requirements(store.getSnapshot()))
    expect(req.view.result.current.reqMap.size).toBeGreaterThan(0)
    expect(board.view.result.current.slots.some((slot) => slot.active)).toBe(true)
    const [reqRenders, boardRenders] = [req.counter.renders, board.counter.renders]
    run(store, (a) => a.switchCartTab('done'))
    run(store, (a) => a.toggleHideCompleted())
    run(store, (a) => a.toggleFavorite('아몬'))
    run(store, (a) => a.setQty('아몬', 1))
    expect(req.counter.renders).toBe(reqRenders)
    expect(board.counter.renders).toBe(boardRenders)
    // The materials mode is UI state.
    act(() => toggleMaterialsExpanded(store.ui))
    expect(board.view.result.current.expanded).toBe(true)
    expect(board.view.result.current.slots).toHaveLength(40)
    expect(board.counter.renders).toBe(boardRenders + 1)
    expect(req.counter.renders).toBe(reqRenders)
  })

  it('useCartUnits and useCartEssenceSummary', () => {
    const { store, wrapper } = setup()
    const active = track(() => useCartUnits('active'), wrapper)
    const shown = track(() => useCartUnits(), wrapper)
    const essence = track(() => useCartEssenceSummary(), wrapper)
    run(store, (a) => a.runPreset(0))
    expect(active.view.result.current.map((unit) => unit.id)).toEqual(shown.view.result.current.map((unit) => unit.id))
    expect(essence.view.result.current.chips.map((chip) => chip.value).some((value) => value > 0)).toBe(true)
    const [activeRenders, essenceRenders] = [active.counter.renders, essence.counter.renders]
    run(store, (a) => a.pauseCartUnit('땅굴파괴자'))
    run(store, (a) => a.toggleHideCompleted())
    expect(active.counter.renders).toBe(activeRenders)
    expect(essence.counter.renders).toBe(essenceRenders)
    run(store, (a) => a.switchCartTab('paused'))
    expect(shown.view.result.current).toEqual([])
    expect(essence.view.result.current.chips.every((chip) => chip.value === 0)).toBe(true)
    expect(active.counter.renders).toBe(activeRenders)
  })

  it('usePresetGroups', () => {
    const { store, wrapper } = setup()
    const groups = track(() => usePresetGroups(), wrapper)
    expect(groups.view.result.current.map((group) => [group.label, group.active])).toEqual([
      ['일반', true],
      ['최종목표', false],
    ])
    run(store, (a) => a.runPreset(3))
    expect(groups.view.result.current[0]!.presets.find((preset) => preset.idx === 3)?.used).toBe(true)
    const renders = groups.counter.renders
    run(store, (a) => a.toggleHideCompleted())
    run(store, (a) => a.switchCartTab('done'))
    expect(groups.counter.renders).toBe(renders)
    act(() => setPresetTab(FINAL_GOAL_PRESET_GROUP, store.ui))
    expect(groups.view.result.current.map((group) => group.active)).toEqual([false, true])
    expect(groups.view.result.current[1]!.presets.at(-1)?.combined).toBe(true)
    // An unknown tab falls back to the first group, as legacy does.
    act(() => setPresetTab('없는 프리셋', store.ui))
    expect(groups.view.result.current.map((group) => group.active)).toEqual([true, false])
  })

  it('unit board: items, counts, select-all state and favorites', () => {
    const { store, wrapper } = setup()
    const items = track(() => useUnitboardItems('테바'), wrapper)
    const favItems = track(() => useUnitboardItems(FAVORITES_COLLECTION), wrapper)
    const counts = track(() => useCategoryCounts(), wrapper)
    const allSelected = track(() => useTabAllSelected(FAVORITES_COLLECTION), wrapper)
    const favTab = track(() => useFavoritesTab(), wrapper)
    const favorites = track(() => useFavorites(), wrapper)
    const isAmon = track(() => useIsFavorite('아몬'), wrapper)
    expect(items.view.result.current.length).toBeGreaterThan(0)
    expect(favItems.view.result.current).toEqual([])
    const itemRenders = items.counter.renders
    run(store, (a) => a.toggleFavorite('나루드'))
    expect(favItems.view.result.current.map((unit) => unit.id)).toEqual(['나루드'])
    expect(favTab.view.result.current).toEqual({ count: 1, hasActive: false })
    expect(isAmon.counter.renders).toBe(1)
    expect(favorites.view.result.current.has('나루드')).toBe(true)
    run(store, (a) => a.selectAllTab(FAVORITES_COLLECTION))
    expect(allSelected.view.result.current).toBe(true)
    expect(favTab.view.result.current).toEqual({ count: 1, hasActive: true })
    expect(counts.view.result.current.get(getCatalog().get('나루드')!.category)).toBe(1)
    const countRenders = counts.counter.renders
    run(store, (a) => a.switchCartTab('paused'))
    expect(counts.counter.renders).toBe(countRenders)
    expect(items.counter.renders).toBe(itemRenders)
  })

  it('useNexusSnapshot with a compare function, and the context identity', () => {
    const { store, wrapper } = setup()
    const ids = track(
      () => useNexusSnapshot((snapshot) => [...snapshot.active.keys()], (a, b) => a.length === b.length && a.every((id, i) => id === b[i])),
      wrapper,
    )
    const ctx = track(() => useNexusContext(), wrapper)
    const first = ctx.view.result.current
    run(store, (a) => a.toggleUnit('아몬'))
    run(store, (a) => a.setQty('아몬', 1))
    run(store, (a) => a.toggleHideCompleted())
    expect(ids.view.result.current).toEqual(['아몬'])
    expect(ids.counter.renders).toBe(2)
    expect(ctx.view.result.current).toBe(first)
    act(() => setNexusView('checklist', store.ui))
    expect(ctx.view.result.current.view).toBe('checklist')
    expect(store.getContext()).toBe(ctx.view.result.current)
  })
})
