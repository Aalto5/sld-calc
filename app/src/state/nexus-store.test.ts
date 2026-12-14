/**
 * The store against the legacy nexus code (tests/legacy/harness.ts, fake timers): the same
 * operations, driven through the store's actions and through legacy's real entry points, must
 * leave byte-identical nexusSaveData and nexusFavorites after every step, from the boot write
 * on. Also: read-only windows never write, other windows' writes are adopted without echo,
 * and the effects (haptic, clearHighlight, toast) follow the op results.
 */
import { createStore } from '@tanstack/react-store'
import { describe, expect, it, vi } from 'vitest'
import { loadLegacyNexus, type LegacyRuntime } from '../../tests/legacy/harness'
import {
  cat,
  createRandom,
  legacyPayload,
  observeLegacy,
  pickUid,
  randomCommand,
  randomFavorites,
  randomRestoreLevels,
  randomSaveData,
  setLegacyRestoreLevels,
  type Random,
} from '../../tests/unit/nexus-support'
import { createNexusContext } from '~/domain/context'
import { parseSaveData, serializeSaveData } from '~/domain/persistence'
import { reconcile } from '~/domain/reconcile'
import { FAVORITES_COLLECTION, smartChangeStep } from '~/domain/selection'
import type { Toast } from '~/domain/state'
import { CATEGORY_TABS, type NexusView } from '~/domain/system'
import { loadDictionary, type LanguageState, type LegacyDictionary } from '~/i18n/language'
import { createNexusStore, translatorFor, type NexusStore } from './nexus-store'
import { STORAGE_KEYS } from './storage'
import { createMemoryStorage, type MemoryStorage } from './test-support'
import { clearTracking, createUiStore, toggleTracking, type UiStore } from './ui'

const SAVE = STORAGE_KEYS.saveData
const FAV = STORAGE_KEYS.favorites
const KOREAN: LanguageState = { lang: 'ko', requested: 'ko', dictionary: null, status: 'ready' }

interface Port {
  store: NexusStore
  ui: UiStore
  storage: MemoryStorage
  toasts: Toast[]
  vibrations: number
  clears: number
}

function createPort(storage: MemoryStorage, view: NexusView, language: LanguageState = KOREAN, mode: 'main' | 'readonly' = 'main'): Port {
  const ui = createUiStore({ nexusView: view })
  const port: Port = { store: null as unknown as NexusStore, ui, storage, toasts: [], vibrations: 0, clears: 0 }
  port.store = createNexusStore({
    catalog: cat,
    mode,
    storage,
    ui,
    language: createStore(language),
    effects: {
      vibrate: () => void port.vibrations++,
      clearHighlight: () => {
        port.clears++
        clearTracking(ui)
      },
      toast: (toast) => void port.toasts.push(toast),
    },
  })
  return port
}

function bootLegacy(storage: Record<string, string>, view: NexusView, english = false): LegacyRuntime {
  const legacy = loadLegacyNexus({ storage, view, timers: 'fake', ...(english ? { language: 'en' as const } : {}) })
  // toggleHighlight needs the checklist board, or it returns before its update.
  legacy.stubElement('checklistContent')
  return legacy
}

function expectStored(port: Port, legacy: LegacyRuntime, label: string): void {
  expect(port.storage.values.get(SAVE), `${label}: nexusSaveData`).toBe(legacy.storage.get(SAVE))
  expect(port.storage.values.get(FAV), `${label}: nexusFavorites`).toBe(legacy.storage.get(FAV))
}

// ---------------------------------------------------------------------------------------------
// Actions, run on both sides

type Action =
  | { t: 'toggleUnit'; uid: string }
  | { t: 'stepKey'; uid: string; delta: number; shift: boolean }
  | { t: 'stepHold'; uid: string; delta: number; shift: boolean; ticks: number }
  | { t: 'setQty'; uid: string; value: number | string }
  | { t: 'selectAll'; key: string }
  | { t: 'cartRow'; action: 'pauseCartItem' | 'removeActiveUnit' | 'removePausedUnit' | 'removeCompletedUnit' | 'restoreUnit' | 'restorePausedUnit'; uid: string }
  | { t: 'cartBulk'; action: 'pauseAllActiveUnits' | 'restoreAllPausedUnits' | 'restoreAllCompletedUnits' | 'clearCartItems' }
  | { t: 'cartTab'; tab: string }
  | { t: 'hideCompleted' }
  | { t: 'resetUnitboard' }
  | { t: 'resetAll' }
  | { t: 'favorite'; uid: string }
  | { t: 'complete'; uid: string; amount: number | undefined }
  | { t: 'group'; op: 'completeGroup' | 'resetGroup'; level: number; levels: [string, number][] }
  | { t: 'command'; text: string }
  | { t: 'preset'; idx: number }
  | { t: 'track'; uid: string | null }
  | { t: 'reload' }

const CART_ROW = {
  pauseCartItem: 'pauseCartUnit',
  removeActiveUnit: 'discardActiveCartUnit',
  removePausedUnit: 'discardPausedCartUnit',
  removeCompletedUnit: 'discardCompletedCartUnit',
  restoreUnit: 'restoreUnit',
  restorePausedUnit: 'restorePausedUnit',
} as const

function applyLegacy(legacy: LegacyRuntime, action: Action): void {
  switch (action.t) {
    case 'toggleUnit':
      return legacy.click({ action: 'toggleUnit', uid: action.uid })
    case 'stepKey':
      return legacy.click({ action: 'smartChange', uid: action.uid, delta: String(action.delta) }, { detail: 0, shiftKey: action.shift })
    case 'stepHold': {
      const target = legacy.element({ action: 'smartChange', uid: action.uid, delta: String(action.delta) })
      legacy.dispatch('pointerdown', { type: 'pointerdown', target, shiftKey: action.shift, stopPropagation() {}, preventDefault() {} })
      legacy.flush()
      for (let tick = 2; tick <= action.ticks; tick++) legacy.runNextTimer()
      return legacy.dispatch('pointerup', { type: 'pointerup' })
    }
    case 'setQty':
      return legacy.nx.setUnitQty(action.uid, action.value)
    case 'selectAll': {
      const tabIdx = CATEGORY_TABS.findIndex((tab) => tab.key === action.key)
      legacy.nx.eval(`_unitboardCollection = ${action.key === FAVORITES_COLLECTION ? "'favorites'" : 'null'}; _activeTabIdx = ${Math.max(0, tabIdx)}`)
      return legacy.click({ action: 'toggleSelectAllTab' })
    }
    case 'cartRow':
      return legacy.click({ action: action.action, uid: action.uid })
    case 'cartBulk':
      return legacy.click({ action: action.action })
    case 'cartTab':
      return legacy.click({ action: 'switchCartTab', tab: action.tab })
    case 'hideCompleted':
      return legacy.click({ action: 'toggleHideCompleted' })
    case 'resetUnitboard':
      return legacy.click({ action: 'resetUnitboard' })
    case 'resetAll':
      legacy.click({ action: 'restoreAllCompleted' })
      legacy.advanceTime(2000)
      return legacy.advanceTime(1500)
    case 'favorite':
      return legacy.click({ action: 'toggleFavorite', uid: action.uid })
    case 'complete':
      if (action.amount === undefined) return legacy.click({ action: 'completeUnit', uid: action.uid })
      legacy.click({ action: 'addComplete', uid: action.uid, batch: String(action.amount) })
      return legacy.advanceTime(300)
    case 'group':
      setLegacyRestoreLevels(legacy, action.levels)
      legacy.click({ action: action.op, level: String(action.level) })
      if (action.op === 'completeGroup') legacy.click({ action: 'completeGroup', level: String(action.level) })
      return
    case 'command':
      return legacy.nx.processCommand(action.text)
    case 'preset':
      return legacy.click({ action: 'runPreset', presetIdx: String(action.idx) })
    case 'track':
      // The UI ends tracking (Escape, outside click) only while something is tracked.
      return legacy.nx.eval(`if (${JSON.stringify(action.uid)} || _currentHighlight) toggleHighlight(${JSON.stringify(action.uid)})`)
    case 'reload':
      throw new Error('reload is handled by the runner')
  }
}

function applyPort(port: Port, action: Action): void {
  const { actions } = port.store
  switch (action.t) {
    case 'toggleUnit':
      return void actions.toggleUnit(action.uid)
    case 'stepKey':
      return void actions.smartChange(action.uid, smartChangeStep(action.delta, 1, action.shift))
    case 'stepHold':
      for (let tick = 1; tick <= action.ticks; tick++) actions.smartChange(action.uid, smartChangeStep(action.delta, tick, action.shift))
      return
    case 'setQty':
      return void actions.setQty(action.uid, action.value)
    case 'selectAll':
      return void actions.selectAllTab(action.key)
    case 'cartRow':
      return void actions[CART_ROW[action.action]](action.uid)
    case 'cartBulk':
      return void actions[action.action]()
    case 'cartTab':
      return void actions.switchCartTab(action.tab)
    case 'hideCompleted':
      return void actions.toggleHideCompleted()
    case 'resetUnitboard':
      return void actions.resetUnitboard()
    case 'resetAll':
      return void actions.resetAll()
    case 'favorite':
      return void actions.toggleFavorite(action.uid)
    case 'complete':
      return void actions.completeUnit(action.uid, action.amount)
    case 'group': {
      const levels = new Map(action.levels)
      return void (action.op === 'completeGroup' ? actions.completeGroup(action.level, levels) : actions.resetGroupCompleted(action.level, levels))
    }
    case 'command':
      return void actions.runCommand(action.text)
    case 'preset':
      return void actions.runPreset(action.idx)
    case 'track':
      return toggleTracking(action.uid, port.ui)
    case 'reload':
      throw new Error('reload is handled by the runner')
  }
}

function randomAction(random: Random, port: Port, english: readonly string[]): Action {
  const state = port.store.getSnapshot()
  const uid = () => pickUid(random, state)
  const roll = random.int(0, 99)
  if (roll < 12) return { t: 'toggleUnit', uid: uid() }
  if (roll < 16) return { t: 'stepKey', uid: uid(), delta: random.pick([1, -1]), shift: random.chance(0.2) }
  if (roll < 20) return { t: 'stepHold', uid: uid(), delta: random.pick([1, -1]), shift: random.chance(0.15), ticks: random.int(1, 14) }
  if (roll < 23) return { t: 'setQty', uid: uid(), value: random.pick([0, -1, 1, 2, 10, 16, 17, '5', 'abc', 2.5]) }
  if (roll < 26) return { t: 'selectAll', key: random.pick([...CATEGORY_TABS.map((tab) => tab.key), FAVORITES_COLLECTION]) }
  if (roll < 34) {
    const action = random.pick(Object.keys(CART_ROW) as (keyof typeof CART_ROW)[])
    const source = action === 'pauseCartItem' || action === 'removeActiveUnit' ? state.active : action === 'removePausedUnit' || action === 'restorePausedUnit' ? state.paused : state.completedTargets
    return { t: 'cartRow', action, uid: source.size && random.chance(0.85) ? random.pick([...source.keys()]) : uid() }
  }
  if (roll < 38) return { t: 'cartBulk', action: random.pick(['pauseAllActiveUnits', 'restoreAllPausedUnits', 'restoreAllCompletedUnits', 'clearCartItems'] as const) }
  if (roll < 44) return { t: 'cartTab', tab: random.pick(['active', 'paused', 'done', 'done', 'bogus']) }
  if (roll < 46) return { t: 'hideCompleted' }
  if (roll < 48) return { t: 'resetUnitboard' }
  if (roll < 49) return { t: 'resetAll' }
  if (roll < 52) return { t: 'favorite', uid: uid() }
  if (roll < 66) {
    const calc = port.store.select.requirements(state)
    const needed = [...calc.reqMap.keys(), ...state.active.keys()]
    return { t: 'complete', uid: needed.length && random.chance(0.8) ? random.pick(needed) : uid(), amount: random.pick([undefined, undefined, 1, 1, 10]) }
  }
  if (roll < 73) {
    return { t: 'group', op: random.chance(0.6) ? 'completeGroup' : 'resetGroup', level: random.pick([2, 3, 4, 5]), levels: randomRestoreLevels(random, cat, state) }
  }
  if (roll < 82) return { t: 'command', text: randomCommand(random, english) }
  if (roll < 92) return { t: 'preset', idx: random.int(-1, 9) }
  if (roll < 97) return { t: 'track', uid: random.chance(0.3) ? null : uid() }
  return { t: 'reload' }
}

// ---------------------------------------------------------------------------------------------

describe('boot', () => {
  it('writes nexusSaveData once and rewrites pruned favorites, as legacy does', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const random = createRandom(seed)
      const initial = { [SAVE]: randomSaveData(random), [FAV]: randomFavorites(random) }
      const legacy = bootLegacy(Object.fromEntries(Object.entries(initial).filter(([, v]) => v !== undefined)) as Record<string, string>, 'unitboard')
      const port = createPort(createMemoryStorage(initial), 'unitboard')
      expectStored(port, legacy, `seed ${seed}`)
      expect(serializeSaveData(port.store.getSnapshot()), `seed ${seed}: in memory`).toBe(legacyPayload(legacy))
      // Favorites are written only when pruning changed them; the save always.
      const writes = port.storage.writes.map(([key]) => key)
      expect(writes.filter((key) => key === SAVE)).toEqual([SAVE])
      expect(writes.includes(FAV), `seed ${seed}: favorites write`).toBe(initial[FAV] !== legacy.storage.get(FAV) || (initial[FAV] === undefined && legacy.storage.has(FAV)))
      expect(port.store.lastWritten()).toBe(legacy.storage.get(SAVE))
    }
  })
})

describe('persistence parity with legacy', () => {
  function scripted(view: NexusView, steps: Action[], initial: Record<string, string> = {}) {
    const legacy = bootLegacy(initial, view)
    const port = createPort(createMemoryStorage(initial), view)
    expectStored(port, legacy, 'boot')
    steps.forEach((action, i) => {
      applyLegacy(legacy, action)
      legacy.flush()
      applyPort(port, action)
      expectStored(port, legacy, `step ${i} ${JSON.stringify(action)}`)
      expect(serializeSaveData(port.store.getSnapshot()), `step ${i}: in memory`).toBe(legacyPayload(legacy))
    })
    return { legacy, port }
  }

  it('saves a cart tab switch with the next commit, not before', () => {
    const { legacy, port } = scripted('unitboard', [
      { t: 'toggleUnit', uid: '나루드' },
      { t: 'cartTab', tab: 'paused' },
      { t: 'cartTab', tab: 'done' },
    ])
    expect(JSON.parse(port.storage.values.get(SAVE)!).cartTab).toBe('active')
    expect(port.store.getSnapshot().cartTab).toBe('done')
    applyLegacy(legacy, { t: 'toggleUnit', uid: '아몬' })
    legacy.flush()
    applyPort(port, { t: 'toggleUnit', uid: '아몬' })
    expectStored(port, legacy, 'after the next commit')
    expect(JSON.parse(port.storage.values.get(SAVE)!).cartTab).toBe('done')
  })

  it('saves a pending cart tab when the tracking highlight changes (legacy toggleHighlight runs the update)', () => {
    const { port } = scripted('checklist', [
      { t: 'toggleUnit', uid: '나루드' },
      { t: 'cartTab', tab: 'paused' },
      { t: 'track', uid: '나루드' },
      { t: 'cartTab', tab: 'done' },
      { t: 'track', uid: '나루드' },
      { t: 'cartTab', tab: 'active' },
      { t: 'track', uid: null },
    ])
    expect(JSON.parse(port.storage.values.get(SAVE)!).cartTab).toBe('done')
  })

  it('keeps legacy byte order through presets, commands, completion, groups and resets', () => {
    scripted('checklist', [
      { t: 'preset', idx: 0 },
      { t: 'preset', idx: 0 },
      { t: 'command', text: '땅굴파괴자*3/없는유닛' },
      { t: 'command', text: '없는유닛' },
      { t: 'complete', uid: '나루드', amount: undefined },
      { t: 'complete', uid: '땅굴파괴자', amount: 1 },
      { t: 'cartRow', action: 'pauseCartItem', uid: '땅굴파괴자' },
      { t: 'hideCompleted' },
      { t: 'favorite', uid: '아몬' },
      { t: 'favorite', uid: '테사다르' },
      { t: 'selectAll', key: FAVORITES_COLLECTION },
      { t: 'group', op: 'completeGroup', level: 5, levels: [['아몬', 5], ['불새케리건', 5], ['비밀작전노바', 5]] },
      { t: 'group', op: 'resetGroup', level: 5, levels: [] },
      { t: 'resetUnitboard' },
      { t: 'cartTab', tab: 'paused' },
      { t: 'cartBulk', action: 'restoreAllPausedUnits' },
      { t: 'resetAll' },
    ])
  })

  it('writes only when the string changed (legacy lastSavedPayload)', () => {
    const legacy = bootLegacy({}, 'unitboard')
    let legacyWrites = 0
    const local = (legacy.context as { localStorage: { setItem(k: string, v: string): void } }).localStorage
    const setItem = local.setItem
    local.setItem = (key, value) => {
      if (key === SAVE) legacyWrites++
      setItem(key, value)
    }
    const port = createPort(createMemoryStorage(), 'unitboard')
    const portWrites = () => port.storage.writes.filter(([key]) => key === SAVE).length - 1
    const steps: Action[] = [
      { t: 'toggleUnit', uid: '땅굴파괴자' },
      { t: 'setQty', uid: '땅굴파괴자', value: 1 },
      { t: 'toggleUnit', uid: '없는유닛' },
      { t: 'cartTab', tab: 'active' },
      { t: 'track', uid: '땅굴파괴자' },
      { t: 'setQty', uid: '땅굴파괴자', value: 3 },
    ]
    for (const action of steps) {
      applyLegacy(legacy, action)
      legacy.flush()
      applyPort(port, action)
      expect(portWrites(), JSON.stringify(action)).toBe(legacyWrites)
    }
    expect(legacyWrites).toBe(2)
  })

  // Action kinds that changed a stored string, across both views (guards against a vacuous run).
  const changedBy = new Set<Action['t']>()

  for (const view of ['unitboard', 'checklist'] as const) {
    it(`seeded random sequences in the ${view} view`, async () => {
      const dictionary: LegacyDictionary = await loadDictionary()
      for (let seed = 1; seed <= 14; seed++) {
        const random = createRandom(seed * 104729 + (view === 'checklist' ? 7 : 0))
        const english = seed % 5 === 0
        const language: LanguageState = english ? { lang: 'en', requested: 'en', dictionary, status: 'ready' } : KOREAN
        const initial: Record<string, string> = {}
        const save = randomSaveData(random)
        const favorites = randomFavorites(random)
        if (save !== undefined) initial[SAVE] = save
        if (favorites !== undefined) initial[FAV] = favorites
        let legacy = bootLegacy(initial, view, english)
        const storage = createMemoryStorage(initial)
        let port = createPort(storage, view, language)
        const englishNames = english ? cat.unitList.map((unit) => translatorFor(language)!(unit.name)).filter((name) => /[A-Za-z]/.test(name)) : []
        const trail: Action[] = []
        const where = () => `seed ${seed} view ${view}${english ? ' en' : ''}\nboot: ${JSON.stringify(initial)}\nactions: ${JSON.stringify(trail)}`
        for (let i = 0; i < 25; i++) {
          const action = randomAction(random, port, englishNames)
          trail.push(action)
          const stored = `${storage.values.get(SAVE)}|${storage.values.get(FAV)}`
          if (action.t === 'reload') {
            port.store.dispose()
            legacy = bootLegacy(Object.fromEntries(legacy.storage), view, english)
            port = createPort(storage, view, language)
          } else {
            const toastStart = legacy.toasts.length
            port.toasts = []
            const effects = action.t === 'stepHold' || action.t === 'stepKey' || action.t === 'track' ? null : observeLegacy(legacy, () => applyLegacy(legacy, action))
            if (!effects) {
              applyLegacy(legacy, action)
              legacy.flush()
            }
            const vibrations = port.vibrations
            const clears = port.clears
            applyPort(port, action)
            if (effects) {
              expect(port.vibrations > vibrations, `haptic\n${where()}`).toBe(effects.haptic)
              expect(port.clears > clears, `clearHighlight\n${where()}`).toBe(effects.clearHighlight)
            }
            expect(port.toasts.map((toast) => [toast.message, toast.type]), `toasts\n${where()}`).toEqual(legacy.toasts.slice(toastStart))
          }
          expectStored(port, legacy, where())
          expect(serializeSaveData(port.store.getSnapshot()), `in memory\n${where()}`).toBe(legacyPayload(legacy))
          if (`${storage.values.get(SAVE)}|${storage.values.get(FAV)}` !== stored) changedBy.add(action.t)
        }
        port.store.dispose()
      }
    }, 120_000)
  }

  it('the seeded sequences changed the stored strings through every kind of action', () => {
    const kinds: Action['t'][] = ['toggleUnit', 'stepKey', 'stepHold', 'setQty', 'selectAll', 'cartRow', 'cartBulk', 'hideCompleted', 'resetUnitboard', 'favorite', 'complete', 'group', 'command', 'preset']
    expect(kinds.filter((kind) => !changedBy.has(kind))).toEqual([])
  })
})

describe('read-only window', () => {
  it('never writes, whatever runs', () => {
    const random = createRandom(99)
    const storage = createMemoryStorage({ [SAVE]: '{"active":[["나루드",2]],"completed":[["아몬",9]]}', [FAV]: '["테사다르","없는유닛"]' })
    const port = createPort(storage, 'checklist', KOREAN, 'readonly')
    expect(port.store.mode).toBe('readonly')
    for (let i = 0; i < 300; i++) {
      const action = randomAction(random, port, [])
      if (action.t !== 'reload') applyPort(port, action)
    }
    port.store.refresh()
    expect(storage.writes).toEqual([])
    expect(port.store.lastWritten()).toBeNull()
  })

  it('re-parses nexusSaveData written by the main window onto its state', () => {
    const storage = createMemoryStorage()
    const port = createPort(storage, 'unitboard', KOREAN, 'readonly')
    const legacy = bootLegacy({}, 'unitboard')
    for (const action of [
      { t: 'preset', idx: 1 },
      { t: 'complete', uid: '나루드', amount: undefined },
      { t: 'cartTab', tab: 'done' },
      { t: 'toggleUnit', uid: '아몬' },
    ] as Action[]) {
      applyLegacy(legacy, action)
      legacy.flush()
      storage.external(SAVE, legacy.storage.get(SAVE)!)
      expect(serializeSaveData(port.store.getSnapshot())).toBe(legacy.storage.get(SAVE))
    }
    // Missing or non-object values keep the state (legacy loadNexusState returns early).
    const before = port.store.getSnapshot()
    storage.external(SAVE, null)
    storage.external(SAVE, '5')
    expect(port.store.getSnapshot()).toBe(before)
    expect(storage.writes).toEqual([])
  })
})

describe('cross-window sync in the main window', () => {
  it('adopts another window’s nexusSaveData without writing it back', () => {
    const storage = createMemoryStorage()
    const port = createPort(storage, 'unitboard')
    const other = bootLegacy({}, 'unitboard')
    applyLegacy(other, { t: 'preset', idx: 4 })
    other.flush()
    const written = other.storage.get(SAVE)!
    const writes = storage.writes.length
    storage.external(SAVE, written)
    expect(serializeSaveData(port.store.getSnapshot())).toBe(written)
    expect(storage.writes.length).toBe(writes)
    expect(port.store.lastWritten()).toBe(written)

    // A commit that ends at the adopted string is not echoed; a real change is written.
    port.store.refresh()
    port.store.actions.toggleHideCompleted()
    port.store.actions.toggleHideCompleted()
    expect(storage.writes.length).toBe(writes + 2)
    expect(storage.values.get(SAVE)).toBe(written)
  })

  it('re-parses unsanitized input like a boot and keeps cart tab and flags of a parse error', () => {
    const storage = createMemoryStorage()
    const port = createPort(storage, 'unitboard')
    port.store.actions.switchCartTab('paused')
    port.store.actions.toggleHideCompleted()
    const raw = '{"active":[["테사다르",3],["아몬",9]],"completed":[["나루드",40]],"cartTab":"bogus"}'
    storage.external(SAVE, raw)
    const expected = parseSaveData(createNexusContext(cat), raw)
    reconcile(createNexusContext(cat), expected)
    expect(serializeSaveData(port.store.getSnapshot())).toBe(serializeSaveData(expected))
    storage.external(SAVE, 'not json')
    expect(port.store.getSnapshot().active.size).toBe(0)
    expect(port.store.getSnapshot().cartTab).toBe('active')
  })

  it('adopts nexusFavorites without writing, and rewrites the save after a clear()', () => {
    const storage = createMemoryStorage({ [FAV]: '["아몬"]' })
    const port = createPort(storage, 'unitboard')
    const writes = storage.writes.length
    storage.external(FAV, '["나루드","테사다르"]')
    expect([...port.store.getFavorites()]).toEqual(['나루드', '태사다르'])
    expect(storage.writes.length).toBe(writes)
    // The same set again keeps the published object.
    const favorites = port.store.getFavorites()
    storage.external(FAV, '["태사다르","나루드"]')
    expect(port.store.getFavorites()).toBe(favorites)

    port.store.actions.toggleUnit('나루드')
    const saved = storage.values.get(SAVE)
    storage.external(null, null)
    expect(port.store.lastWritten()).toBeNull()
    port.store.refresh()
    expect(storage.values.get(SAVE)).toBe(saved)
  })

  it('stops listening after dispose()', () => {
    const storage = createMemoryStorage()
    const port = createPort(storage, 'unitboard')
    port.store.dispose()
    storage.external(SAVE, '{"active":[["나루드",1]]}')
    expect(port.store.getSnapshot().active.size).toBe(0)
  })
})

describe('effects', () => {
  it('vibrates, clears the highlight and toasts as the op results say', () => {
    const port = createPort(createMemoryStorage(), 'checklist')
    const { actions } = port.store
    const effects = () => ({ vibrations: port.vibrations, clears: port.clears, toasts: port.toasts.map((toast) => toast.message) })
    const reset = () => {
      port.vibrations = 0
      port.clears = 0
      port.toasts = []
    }
    actions.toggleUnit('나루드')
    expect(effects()).toEqual({ vibrations: 0, clears: 0, toasts: [] })
    reset()
    actions.pauseCartUnit('나루드')
    expect(effects()).toEqual({ vibrations: 1, clears: 0, toasts: [] })
    reset()
    actions.restorePausedUnit('나루드')
    toggleTracking('나루드', port.ui)
    reset()
    actions.resetUnitboard()
    expect(effects()).toEqual({ vibrations: 1, clears: 1, toasts: ['1종 선택 해제됨 · 보류·완료·재료 유지 ✓'] })
    expect(port.ui.get().tracking).toBeNull()
    reset()
    actions.runCommand('없는유닛')
    expect(effects()).toEqual({ vibrations: 0, clears: 0, toasts: ['유닛을 찾을 수 없습니다.'] })
    reset()
    expect(actions.toggleFavorite('아몬')).toBe(true)
    expect(actions.toggleFavorite('없는유닛')).toBeNull()
    expect(effects()).toEqual({ vibrations: 1, clears: 0, toasts: [] })
  })

  it('defaults: navigator.vibrate(15), the ui tracking and translated toasts', async () => {
    const vibrate = vi.fn()
    vi.stubGlobal('navigator', { vibrate })
    const dictionary = await loadDictionary()
    const ui = createUiStore({ tracking: '나루드' })
    const toasts: string[] = []
    const store = createNexusStore({
      catalog: cat,
      storage: createMemoryStorage(),
      ui,
      language: createStore<LanguageState>({ lang: 'en', requested: 'en', dictionary, status: 'ready' }),
      effects: { toast: (toast, translate) => void toasts.push(translate ? translate(toast.message) : toast.message) },
    })
    store.actions.toggleUnit('나루드')
    store.actions.resetUnitboard()
    expect(vibrate).toHaveBeenCalledWith(15)
    expect(ui.get().tracking).toBeNull()
    expect(toasts).toHaveLength(1)
    expect(toasts[0]).not.toMatch(/[가-힣]/)
    vi.unstubAllGlobals()
  })
})

describe('actions', () => {
  it('narrow switchToUnitboard to legacy’s condition and lift the command duties of presets', () => {
    const port = createPort(createMemoryStorage(), 'unitboard')
    expect(port.store.actions.runCommand('나루드')).toMatchObject({ matched: 1, clearInput: true, switchToUnitboard: false })
    port.ui.setState((prev) => ({ ...prev, nexusView: 'checklist' }))
    expect(port.store.actions.runCommand('아몬')).toMatchObject({ matched: 1, clearInput: true, switchToUnitboard: true })
    expect(port.store.actions.runCommand('없는유닛')).toMatchObject({ matched: 0, clearInput: true, switchToUnitboard: false })
    expect(port.store.actions.runCommand('  ')).toMatchObject({ blank: true, clearInput: false })
    expect(port.store.actions.runPreset(3)).toMatchObject({ ran: true, clearInput: true, switchToUnitboard: true })
    expect(port.store.actions.runPreset(3)).toMatchObject({ ran: false, clearInput: false, switchToUnitboard: false })
  })

  it('publish unchanged Maps with their previous identity', () => {
    const port = createPort(createMemoryStorage(), 'unitboard')
    const { actions } = port.store
    actions.toggleUnit('나루드')
    const before = port.store.getSnapshot()
    actions.switchCartTab('paused')
    const after = port.store.getSnapshot()
    expect(after).not.toBe(before)
    expect(after.active).toBe(before.active)
    expect(after.completed).toBe(before.completed)
    actions.toggleUnit('없는유닛')
    expect(port.store.getSnapshot()).toBe(after)
    expect(Object.isFrozen(after)).toBe(true)
  })
})
