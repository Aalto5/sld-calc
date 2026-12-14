import { describe, expect, it } from 'vitest'
import { fromLegacy, loadLegacyNexus } from '../../tests/legacy/harness'
import { POOLS, cat, contextFor, createRandom, legacyPayload, randomState, seedLegacy } from '../../tests/unit/nexus-support'
import { serializeSaveData } from './persistence'
import { reconcile } from './reconcile'
import {
  FAVORITES_COLLECTION,
  getCartMap,
  getCartUnits,
  getSelectAllItems,
  getUnitboardDisplayItems,
  getUnitboardItems,
  isTabAllSelected,
  smartChange,
  smartChangeStep,
} from './selection'
import { createEmptyState } from './state'
import { CART_TABS, CATEGORY_TABS } from './system'

const KEYS = [...CATEGORY_TABS.map((tab) => tab.key), FAVORITES_COLLECTION]
const ids = (units: readonly { id: string }[]) => units.map((unit) => unit.id)

function setLegacyFavorites(legacy: ReturnType<typeof loadLegacyNexus>, favorites: Set<string>) {
  ;(legacy.context as any).__favorites = [...favorites]
  legacy.nx.eval('_favorites.clear(); window.__favorites.forEach((id) => _favorites.add(id))')
}

describe('unit board lists parity with nexus/app.js', () => {
  const legacy = loadLegacyNexus()
  const random = createRandom(21)
  const favoriteSets = [new Set<string>(), new Set(POOLS.all.slice(0, 40)), ...Array.from({ length: 8 }, () => new Set(Array.from({ length: 12 }, () => random.pick(POOLS.all))))]

  it('lists the visible units of each tab in raw data order (getUnitboardVisibleItems)', () => {
    for (const favorites of favoriteSets) {
      setLegacyFavorites(legacy, favorites)
      for (const key of KEYS) {
        expect(ids(getUnitboardItems(cat, key, favorites)), key).toEqual(fromLegacy(legacy.nx.getUnitboardVisibleItems(key).map((unit: { id: string }) => unit.id)))
      }
    }
  })

  it('orders the cards like the rendered unit board, 데하카의오른팔 before 데하카고치', () => {
    for (const favorites of favoriteSets) {
      setLegacyFavorites(legacy, favorites)
      for (const key of KEYS) {
        const group = legacy.stubElement(`cat-group-${key}`)
        legacy.nx.eval(`ensureUnitboardCategory(${JSON.stringify(key)})`)
        const rendered = [...String(group.innerHTML).matchAll(/<article id="card-[^"]*" class="unit-card[^"]*"[^>]*data-uid="([^"]*)"/g)].map((match) => match[1])
        expect(ids(getUnitboardDisplayItems(cat, key, favorites)), key).toEqual(rendered)
      }
    }
    const zerg = ids(getUnitboardDisplayItems(cat, '저그'))
    expect(zerg.indexOf('데하카의오른팔') + 1).toBe(zerg.indexOf('데하카고치'))
  })

  it('selects all in the legacy order and reports 전체 선택 해제 like the tab UI', () => {
    const button = legacy.stubElement('btnSelectAllTab')
    for (const favorites of favoriteSets) {
      setLegacyFavorites(legacy, favorites)
      for (const key of KEYS) {
        const state = createEmptyState()
        const items = getSelectAllItems(cat, key, favorites)
        for (const allSelected of [false, true]) {
          state.active.clear()
          items.forEach((unit, index) => (allSelected || index % 2) && state.active.set(unit.id, 1))
          seedLegacy(legacy, state)
          const tabIdx = Math.max(0, CATEGORY_TABS.findIndex((tab) => tab.key === key))
          legacy.nx.eval(`_unitboardCollection = ${key === FAVORITES_COLLECTION ? "'favorites'" : 'null'}; _activeTabIdx = ${tabIdx}; updateTabsUI()`)
          expect(isTabAllSelected(cat, state, key, favorites), `${key} ${allSelected}`).toBe(String(button.innerHTML).includes('전체 선택 해제'))
          expect(items.length === 0, key).toBe(button.disabled)
        }
      }
    }
  })
})

describe('cart lists parity with nexus/app.js', () => {
  it('lists each cart tab like getUnitsFromMap(getCurrentCartUnitMap())', () => {
    const legacy = loadLegacyNexus()
    const random = createRandom(22)
    for (let i = 0; i < 100; i++) {
      const state = randomState(random, { junk: i % 3 === 0 })
      for (const tab of CART_TABS) {
        state.cartTab = tab
        seedLegacy(legacy, state)
        expect(ids(getCartUnits(cat, state)), `#${i} ${tab}`).toEqual(fromLegacy(legacy.nx.eval('getUnitsFromMap(getCurrentCartUnitMap()).map((unit) => unit.id)')))
        expect([...getCartMap(state).keys()]).toEqual(fromLegacy(legacy.nx.eval('[...getCurrentCartUnitMap().keys()]')))
      }
    }
  })
})

describe('stepper hold-to-repeat parity', () => {
  it('accelerates like the legacy hold (×1 until tick 5, then ⌊tick / 6⌋ + 1; Shift ×5)', () => {
    const legacy = loadLegacyNexus({ timers: 'fake' })
    const ctx = contextFor('unitboard')
    for (const [uid, delta, shift, start] of [
      ['특공대레이너', 1, false, 0],
      ['땅굴파괴자', -1, false, 16],
      ['원시케리건', 1, true, 0],
      ['원시케리건', -1, true, 9],
      ['짐레이너', 1, false, 3],
      ['나루드', 1, false, 0],
    ] as const) {
      const state = createEmptyState()
      if (start) state.active.set(uid, start)
      seedLegacy(legacy, state)
      legacy.nx.debouncedUpdateAllPanels()
      legacy.flush()
      reconcile(ctx, state)
      legacy.dispatch('pointerdown', { type: 'pointerdown', target: legacy.element({ action: 'smartChange', uid, delta: String(delta) }), shiftKey: shift, stopPropagation() {}, preventDefault() {} })
      legacy.flush()
      for (let tick = 1; tick <= 20; tick++) {
        if (tick > 1) expect(legacy.runNextTimer()).toBe(true)
        if (smartChange(ctx, state, uid, smartChangeStep(delta, tick, shift)).commit) reconcile(ctx, state)
        expect(serializeSaveData(state), `${uid} ${delta} tick ${tick}`).toBe(legacyPayload(legacy))
      }
      legacy.dispatch('pointerup', { type: 'pointerup' })
      expect(legacy.pendingTimers()).toBe(0)
    }
  })

  it('steps by the documented multipliers', () => {
    expect([1, 5, 6, 11, 12, 18].map((tick) => smartChangeStep(1, tick))).toEqual([1, 1, 2, 2, 3, 4])
    expect(smartChangeStep(-1, 1, true)).toBe(-5)
  })
})
