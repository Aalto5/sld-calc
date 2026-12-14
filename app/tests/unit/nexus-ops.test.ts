/**
 * Every state operation of the port against its legacy entry point, on many seeded states in
 * both views: the resulting state, and the OpResult (commit, haptic, clearHighlight, toast)
 * against what legacy did (update requested, navigator.vibrate, toggleHighlight(null), showToast).
 */
import { describe, expect, it } from 'vitest'
import { loadLegacyNexus, type LegacyRuntime } from '../legacy/harness'
import {
  POOLS,
  cat,
  contextFor,
  createRandom,
  legacyPayload,
  observeLegacy,
  pickUid,
  portEffects,
  randomCommand,
  randomRestoreLevels,
  randomState,
  seedLegacy,
  setLegacyRestoreLevels,
  type Random,
} from './nexus-support'
import { serializeSaveData } from '~/domain/persistence'
import { runPreset } from '~/domain/presets'
import { completeGroup, completeUnit, resetGroupCompleted } from '~/domain/progress'
import { calculateBoardRequirements } from '~/domain/requirements'
import { reconcile } from '~/domain/reconcile'
import { processCommand } from '~/domain/search'
import {
  FAVORITES_COLLECTION,
  clearCartItems,
  discardActiveCartUnit,
  discardCompletedCartUnit,
  discardPausedCartUnit,
  pauseAllActiveUnits,
  pauseCartUnit,
  resetAll,
  resetUnitboard,
  restoreAllCompletedUnits,
  restoreAllPausedUnits,
  restorePausedUnit,
  restoreUnit,
  setUnitQty,
  smartChange,
  smartChangeStep,
  switchCartTab,
  toggleHideCompleted,
  toggleSelectAllTab,
  toggleUnitSelection,
} from '~/domain/selection'
import { cloneState, type NexusContext, type NexusState, type OpResult } from '~/domain/state'
import { CATEGORY_TABS, type NexusView, type UnitId } from '~/domain/system'

interface OpCase {
  name: string
  legacy(legacy: LegacyRuntime): void
  port(ctx: NexusContext, state: NexusState): OpResult
  /** The stepper press itself vibrates in legacy (startSmartChange); that stays in the UI. */
  uiHaptic?: boolean
}

function buildCases(random: Random, state: NexusState): OpCase[] {
  const any = () => pickUid(random, state)
  const from = (map: ReadonlyMap<UnitId, number>) => (map.size && random.chance(0.8) ? random.pick([...map.keys()]) : any())
  const needed = () => {
    const calc = calculateBoardRequirements(cat, state.active, state.completed)
    const ids = [...calc.reqMap.keys(), ...state.active.keys()]
    return ids.length && random.chance(0.85) ? random.pick(ids) : any()
  }
  const cases: OpCase[] = []
  const add = (name: string, legacyRun: OpCase['legacy'], port: OpCase['port'], uiHaptic = false) => cases.push({ name, legacy: legacyRun, port, uiHaptic })

  const toggled = any()
  add(`toggleUnit ${toggled}`, (l) => l.click({ action: 'toggleUnit', uid: toggled }), (ctx, s) => toggleUnitSelection(ctx, s, toggled, 1))

  const stepped = from(state.active)
  const delta = random.pick([1, -1])
  const shift = random.chance(0.25)
  add(
    `smartChange ${stepped} ${delta}${shift ? ' shift' : ''}`,
    (l) => l.click({ action: 'smartChange', uid: stepped, delta: String(delta) }, { detail: 0, shiftKey: shift }),
    (ctx, s) => smartChange(ctx, s, stepped, smartChangeStep(delta, 1, shift)),
    true,
  )

  const typed = from(state.active)
  const value = random.pick<number | string>([0, -1, 1, 2, 10, 16, 17, '5', 'abc', '', Number.NaN, 2.5, '-3'])
  add(`setUnitQty ${typed} ${String(value)}`, (l) => l.nx.setUnitQty(typed, value), (ctx, s) => setUnitQty(ctx, s, typed, value))

  const key = random.pick([...CATEGORY_TABS.map((tab) => tab.key), FAVORITES_COLLECTION, FAVORITES_COLLECTION])
  const favorites = new Set(Array.from({ length: random.int(0, 6) }, () => random.pick(random.chance(0.7) ? [...state.active.keys(), ...POOLS.selectable] : POOLS.all)))
  add(
    `toggleSelectAllTab ${key}`,
    (l) => {
      ;(l.context as any).__favorites = [...favorites]
      const tabIdx = Math.max(0, CATEGORY_TABS.findIndex((tab) => tab.key === key))
      l.nx.eval(`_favorites.clear(); window.__favorites.forEach((id) => _favorites.add(id)); _unitboardCollection = ${key === FAVORITES_COLLECTION ? "'favorites'" : 'null'}; _activeTabIdx = ${tabIdx}`)
      l.click({ action: 'toggleSelectAllTab' })
    },
    (ctx, s) => toggleSelectAllTab(ctx, s, key, favorites),
  )

  const rowOps = [
    ['pauseCartItem', state.active, pauseCartUnit],
    ['removeActiveUnit', state.active, discardActiveCartUnit],
    ['removePausedUnit', state.paused, discardPausedCartUnit],
    ['removeCompletedUnit', state.completedTargets, discardCompletedCartUnit],
    ['restoreUnit', state.completedTargets, restoreUnit],
    ['restorePausedUnit', state.paused, restorePausedUnit],
  ] as const
  for (const [action, map, op] of rowOps) {
    const uid = from(map)
    add(`${action} ${uid}`, (l) => l.click({ action, uid }), (ctx, s) => op(ctx, s, uid))
  }

  const bulkOps = [
    ['pauseAllActiveUnits', pauseAllActiveUnits],
    ['restoreAllPausedUnits', restoreAllPausedUnits],
    ['restoreAllCompletedUnits', restoreAllCompletedUnits],
    ['clearCartItems', clearCartItems],
  ] as const
  for (const [action, op] of bulkOps) add(action, (l) => l.click({ action }), (ctx, s) => op(ctx, s))

  const tab = random.pick(['active', 'paused', 'done', 'bogus', ''])
  add(`switchCartTab '${tab}'`, (l) => l.click({ action: 'switchCartTab', tab }), (_ctx, s) => switchCartTab(s, tab))
  add('toggleHideCompleted', (l) => l.click({ action: 'toggleHideCompleted' }), (_ctx, s) => toggleHideCompleted(s))
  add('resetUnitboard', (l) => l.click({ action: 'resetUnitboard' }), (ctx, s) => resetUnitboard(ctx, s))

  const done = needed()
  add(`completeUnit ${done}`, (l) => l.click({ action: 'completeUnit', uid: done }), (ctx, s) => completeUnit(ctx, s, done))
  const batch = random.pick([1, 10])
  const added = needed()
  add(`addComplete ${added} ${batch}`, (l) => l.click({ action: 'addComplete', uid: added, batch: String(batch) }), (ctx, s) => completeUnit(ctx, s, added, batch))
  const odd = random.pick([0, -1, 2, 2.5, 11, Number.NaN])
  const oddUid = needed()
  add(`completeUnit ${oddUid} ${odd}`, (l) => l.checklist.completeUnit(oddUid, odd), (ctx, s) => completeUnit(ctx, s, oddUid, odd))

  const levels = randomRestoreLevels(random, cat, state)
  const level = random.pick([2, 3, 4, 5, 1, 6])
  add(
    `completeGroup ${level}`,
    (l) => {
      setLegacyRestoreLevels(l, levels)
      l.click({ action: 'completeGroup', level: String(level) })
      l.click({ action: 'completeGroup', level: String(level) })
    },
    (ctx, s) => completeGroup(ctx, s, level, new Map(levels)),
  )
  add(
    `resetGroup ${level}`,
    (l) => {
      setLegacyRestoreLevels(l, levels)
      l.click({ action: 'resetGroup', level: String(level) })
    },
    (ctx, s) => resetGroupCompleted(ctx, s, level, new Map(levels)),
  )

  const presetIdx = random.int(-1, 9)
  add(`runPreset ${presetIdx}`, (l) => l.click({ action: 'runPreset', presetIdx: String(presetIdx) }), (ctx, s) => runPreset(ctx, s, presetIdx))
  const command = randomCommand(random)
  add(`processCommand ${command}`, (l) => l.nx.processCommand(command), (ctx, s) => processCommand(ctx, s, command))
  return cases
}

function runOps(view: NexusView, seed: number, states: number) {
  const legacy = loadLegacyNexus({ view, timers: 'fake' })
  const ctx = contextFor(view)
  const random = createRandom(seed)
  let checked = 0
  for (let i = 0; i < states; i++) {
    const base = randomState(random, { junk: i % 5 === 0 })
    for (const op of buildCases(random, base)) {
      const label = `${view} state #${i} ${serializeSaveData(base)}: ${op.name}`
      const state = cloneState(base)
      seedLegacy(legacy, state)
      const observed = observeLegacy(legacy, () => op.legacy(legacy))
      const result = op.port(ctx, state)
      if (result.commit) reconcile(ctx, state)
      expect(serializeSaveData(state), label).toBe(legacyPayload(legacy))
      const expected = op.uiHaptic ? { ...observed, haptic: false } : observed
      if (op.uiHaptic) expect(observed.haptic, `${label}: stepper press vibrates`).toBe(true)
      expect(portEffects(result), label).toEqual(expected)
      legacy.advanceTime(5000)
      checked++
    }
  }
  return checked
}

describe('state operations against their legacy entry points', () => {
  for (const view of ['unitboard', 'checklist'] as const) {
    it(`match state and effects in ${view} view`, () => {
      expect(runOps(view, view === 'unitboard' ? 11 : 12, 120)).toBeGreaterThan(120 * 20)
    }, 60_000)
  }

  it('reset all (2 s confirm) matches resetAll; a second click within 2 s cancels', () => {
    const legacy = loadLegacyNexus({ timers: 'fake' })
    const ctx = contextFor('unitboard')
    const random = createRandom(99)
    for (let i = 0; i < 30; i++) {
      const state = randomState(random)
      seedLegacy(legacy, state)
      const cancelled = observeLegacy(legacy, () => {
        legacy.click({ action: 'restoreAllCompleted' })
        legacy.advanceTime(1000)
        legacy.click({ action: 'restoreAllCompleted' })
        legacy.advanceTime(5000)
      })
      expect(cancelled).toEqual({ commit: false, haptic: false, clearHighlight: false, toasts: [] })
      expect(legacyPayload(legacy)).toBe(serializeSaveData(state))

      // Legacy commits inside the timer and the fake clock flushes it, so `commit` is read from the save.
      const confirmed = observeLegacy(legacy, () => {
        legacy.click({ action: 'restoreAllCompleted' })
        legacy.advanceTime(2000)
      })
      const result = resetAll(ctx, state)
      reconcile(ctx, state)
      expect(portEffects(result)).toEqual({ ...confirmed, commit: true })
      expect(legacy.storage.get('nexusSaveData')).toBe(serializeSaveData(state))
      legacy.advanceTime(5000)
    }
  })
})
