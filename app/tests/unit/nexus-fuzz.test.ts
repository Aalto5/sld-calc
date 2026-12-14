/**
 * Seeded randomized action sequences run against the legacy nexus code (VM harness, fake
 * timers) and the domain port side by side. After every action the persisted nexusSaveData
 * and nexusFavorites strings, the in-memory payload, the requirements and the toasts must be
 * identical.
 *
 * Legacy is driven through its real entry points: the document click switch for every
 * data-action (including the two-click group completion, whose confirm timer runs on the fake
 * clock), pointerdown + timer ticks + pointerup for stepper holds, the 2 s reset-all pending
 * timer, processCommand for the search box and a fresh boot for reloads. After each action the
 * fake clock advances 5 s, so the 300 ms complete lock and the 4 s confirm have expired.
 *
 * Size: FUZZ_SEQUENCES (per view, default 40) × FUZZ_ACTIONS (default 30); FUZZ_SEED offsets
 * the seeds; FUZZ_REPORT=<file> appends per-action statistics. A mismatch reports the seed and
 * the action prefix.
 */
import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { loadLegacyNexus, type LegacyRuntime } from '../legacy/harness'
import {
  cat,
  contextFor,
  createRandom,
  legacyPayload,
  legacyRequirements,
  pickUid,
  portRequirements,
  randomCommand,
  randomFavorites,
  randomRestoreLevels,
  randomSaveData,
  setLegacyRestoreLevels,
  type Random,
} from './nexus-support'
import { parseFavorites, parseSaveData, serializeFavorites, serializeSaveData, toggleFavorite } from '~/domain/persistence'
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
import type { NexusContext, NexusState, OpResult, Toast } from '~/domain/state'
import { CATEGORY_TABS, type NexusView, type UnitId } from '~/domain/system'

const SEQUENCES = Number(process.env.FUZZ_SEQUENCES ?? 40)
const ACTIONS = Number(process.env.FUZZ_ACTIONS ?? 30)
const SEED_BASE = Number(process.env.FUZZ_SEED ?? 1)

type Action =
  | { t: 'toggleUnit'; uid: string }
  | { t: 'stepKey'; uid: string; delta: string; shift: boolean }
  | { t: 'stepHold'; uid: string; delta: number; shift: boolean; ticks: number }
  | { t: 'setQty'; uid: string; value: number | string }
  | { t: 'selectAll'; key: string }
  | { t: 'cartRow'; action: 'pauseCartItem' | 'removeActiveUnit' | 'removePausedUnit' | 'removeCompletedUnit' | 'restoreUnit' | 'restorePausedUnit'; uid: string }
  | { t: 'cartBulk'; action: 'pauseAllActiveUnits' | 'restoreAllPausedUnits' | 'restoreAllCompletedUnits' | 'clearCartItems' }
  | { t: 'cartTab'; tab: string }
  | { t: 'hideCompleted' }
  | { t: 'resetUnitboard' }
  | { t: 'resetAll'; cancel: boolean }
  | { t: 'favorite'; uid: string }
  | { t: 'complete'; uid: string; amount: number | undefined; via: 'click' | 'direct' }
  | { t: 'group'; op: 'completeGroup' | 'resetGroup'; level: string; levels: [string, number][] }
  | { t: 'command'; text: string }
  | { t: 'preset'; idx: string }
  | { t: 'reload' }

interface PortSide {
  ctx: NexusContext
  state: NexusState
  favorites: Set<UnitId>
  /** Last nexusSaveData written. */
  saved: string | undefined
  savedFavorites: string | undefined
  toasts: Toast[]
}

interface Sequence {
  seed: number
  view: NexusView
  english: boolean
  bootSave: string | undefined
  bootFavorites: string | undefined
  actions: Action[]
}

function englishNames(legacy: LegacyRuntime): string[] {
  return cat.unitList.map((unit) => legacy.i18n!.translate(unit.name)).filter((name) => /[A-Za-z]/.test(name))
}

function randomAction(random: Random, port: PortSide, english: string[]): Action {
  const { state } = port
  const uid = () => pickUid(random, state)
  const roll = random.int(0, 99)
  if (roll < 12) return { t: 'toggleUnit', uid: uid() }
  if (roll < 17) return { t: 'stepKey', uid: uid(), delta: random.pick(['1', '-1', '1', '-1', 'x']), shift: random.chance(0.2) }
  if (roll < 22) return { t: 'stepHold', uid: uid(), delta: random.pick([1, -1]), shift: random.chance(0.15), ticks: random.int(1, 16) }
  if (roll < 25) return { t: 'setQty', uid: uid(), value: random.pick([0, -1, 1, 2, 10, 16, 17, '5', 'abc', '', ' ', Number.NaN, 2.5, '-3']) }
  if (roll < 28) return { t: 'selectAll', key: random.pick([...CATEGORY_TABS.map((tab) => tab.key), FAVORITES_COLLECTION]) }
  if (roll < 37) {
    const action = random.pick(['pauseCartItem', 'removeActiveUnit', 'removePausedUnit', 'removeCompletedUnit', 'restoreUnit', 'restorePausedUnit'] as const)
    const source = action === 'pauseCartItem' || action === 'removeActiveUnit' ? state.active : action === 'removePausedUnit' || action === 'restorePausedUnit' ? state.paused : state.completedTargets
    return { t: 'cartRow', action, uid: source.size && random.chance(0.85) ? random.pick([...source.keys()]) : uid() }
  }
  if (roll < 42) return { t: 'cartBulk', action: random.pick(['pauseAllActiveUnits', 'restoreAllPausedUnits', 'restoreAllCompletedUnits', 'clearCartItems'] as const) }
  if (roll < 45) return { t: 'cartTab', tab: random.pick(['active', 'paused', 'done', 'done', 'bogus', '']) }
  if (roll < 47) return { t: 'hideCompleted' }
  if (roll < 49) return { t: 'resetUnitboard' }
  if (roll < 50) return { t: 'resetAll', cancel: random.chance(0.3) }
  if (roll < 53) return { t: 'favorite', uid: uid() }
  if (roll < 70) {
    const calc = calculateBoardRequirements(port.ctx.cat, state.active, state.completed)
    const needed = [...calc.reqMap.keys(), ...state.active.keys()]
    const target = needed.length && random.chance(0.8) ? random.pick(needed) : uid()
    const direct = random.chance(0.15)
    const amount = direct ? random.pick([undefined, 0, -1, 1, 2, 2.5, 10, 11, Number.NaN, 100]) : random.pick([undefined, undefined, 1, 1, 10])
    return { t: 'complete', uid: target, amount, via: direct ? 'direct' : 'click' }
  }
  if (roll < 78) {
    return {
      t: 'group',
      op: random.chance(0.6) ? 'completeGroup' : 'resetGroup',
      level: random.pick(['2', '3', '4', '5', '2', '3', '4', '5', '1', '6', 'x']),
      levels: randomRestoreLevels(random, port.ctx.cat, port.state),
    }
  }
  if (roll < 88) return { t: 'command', text: randomCommand(random, english) }
  if (roll < 97) return { t: 'preset', idx: random.pick(['0', '1', '2', '3', '4', '5', '6', '7', '8', '8', '9', '-1', 'x']) }
  return { t: 'reload' }
}

function bootLegacy(seq: Sequence, storage: Record<string, string>): LegacyRuntime {
  return loadLegacyNexus({ storage, view: seq.view, timers: 'fake', ...(seq.english ? { language: 'en' as const } : {}) })
}

function bootPort(ctx: NexusContext, save: string | undefined, favoritesRaw: string | undefined): PortSide {
  const parsed = parseFavorites(ctx.cat, favoritesRaw)
  const state = parseSaveData(ctx, save)
  reconcile(ctx, state)
  return {
    ctx,
    state,
    favorites: parsed.favorites,
    saved: serializeSaveData(state),
    savedFavorites: parsed.changed ? serializeFavorites(parsed.favorites) : favoritesRaw,
    toasts: [],
  }
}

/** The store's job after an operation: reconcile and persist on commit, collect the toast. */
function settle(port: PortSide, result: OpResult): void {
  if (result.commit) {
    reconcile(port.ctx, port.state)
    port.saved = serializeSaveData(port.state)
  }
  if (result.toast) port.toasts.push(result.toast)
}

function applyLegacy(legacy: LegacyRuntime, action: Action): void {
  switch (action.t) {
    case 'toggleUnit':
      legacy.click({ action: 'toggleUnit', uid: action.uid })
      break
    case 'stepKey':
      legacy.click({ action: 'smartChange', uid: action.uid, delta: action.delta }, { detail: 0, shiftKey: action.shift })
      break
    case 'stepHold': {
      const target = legacy.element({ action: 'smartChange', uid: action.uid, delta: String(action.delta) })
      legacy.dispatch('pointerdown', { type: 'pointerdown', target, shiftKey: action.shift, stopPropagation() {}, preventDefault() {} })
      legacy.flush()
      for (let tick = 2; tick <= action.ticks; tick++) legacy.runNextTimer()
      legacy.dispatch('pointerup', { type: 'pointerup' })
      break
    }
    case 'setQty':
      legacy.nx.setUnitQty(action.uid, action.value)
      break
    case 'selectAll': {
      const tabIdx = CATEGORY_TABS.findIndex((tab) => tab.key === action.key)
      legacy.nx.eval(`_unitboardCollection = ${action.key === FAVORITES_COLLECTION ? "'favorites'" : 'null'}; _activeTabIdx = ${Math.max(0, tabIdx)}`)
      legacy.click({ action: 'toggleSelectAllTab' })
      break
    }
    case 'cartRow':
      legacy.click({ action: action.action, uid: action.uid })
      break
    case 'cartBulk':
      legacy.click({ action: action.action })
      break
    case 'cartTab':
      legacy.click({ action: 'switchCartTab', tab: action.tab })
      break
    case 'hideCompleted':
      legacy.click({ action: 'toggleHideCompleted' })
      break
    case 'resetUnitboard':
      legacy.click({ action: 'resetUnitboard' })
      break
    case 'resetAll':
      legacy.click({ action: 'restoreAllCompleted' })
      if (action.cancel) {
        legacy.advanceTime(1000)
        legacy.click({ action: 'restoreAllCompleted' })
      }
      legacy.advanceTime(2000)
      legacy.advanceTime(1500)
      break
    case 'favorite':
      legacy.click({ action: 'toggleFavorite', uid: action.uid })
      break
    case 'complete':
      if (action.via === 'direct') legacy.checklist.completeUnit(action.uid, action.amount)
      else if (action.amount === undefined) legacy.click({ action: 'completeUnit', uid: action.uid })
      else legacy.click({ action: 'addComplete', uid: action.uid, batch: String(action.amount) })
      break
    case 'group':
      setLegacyRestoreLevels(legacy, action.levels)
      legacy.click({ action: action.op, level: action.level })
      if (action.op === 'completeGroup') legacy.click({ action: 'completeGroup', level: action.level })
      break
    case 'command':
      legacy.nx.processCommand(action.text)
      break
    case 'preset':
      legacy.click({ action: 'runPreset', presetIdx: action.idx })
      break
    case 'reload':
      throw new Error('reload is handled by the runner')
  }
  legacy.flush()
  legacy.advanceTime(5000)
}

function applyPort(port: PortSide, action: Action): void {
  const { ctx, state } = port
  switch (action.t) {
    case 'toggleUnit':
      return settle(port, toggleUnitSelection(ctx, state, action.uid, 1))
    case 'stepKey':
      return settle(port, smartChange(ctx, state, action.uid, smartChangeStep(parseInt(action.delta, 10), 1, action.shift)))
    case 'stepHold':
      for (let tick = 1; tick <= action.ticks; tick++) settle(port, smartChange(ctx, state, action.uid, smartChangeStep(action.delta, tick, action.shift)))
      return
    case 'setQty':
      return settle(port, setUnitQty(ctx, state, action.uid, action.value))
    case 'selectAll':
      return settle(port, toggleSelectAllTab(ctx, state, action.key, port.favorites))
    case 'cartRow': {
      const op = {
        pauseCartItem: pauseCartUnit,
        removeActiveUnit: discardActiveCartUnit,
        removePausedUnit: discardPausedCartUnit,
        removeCompletedUnit: discardCompletedCartUnit,
        restoreUnit,
        restorePausedUnit,
      }[action.action]
      return settle(port, op(ctx, state, action.uid))
    }
    case 'cartBulk': {
      const op = { pauseAllActiveUnits, restoreAllPausedUnits, restoreAllCompletedUnits, clearCartItems }[action.action]
      return settle(port, op(ctx, state))
    }
    case 'cartTab':
      return settle(port, switchCartTab(state, action.tab))
    case 'hideCompleted':
      return settle(port, toggleHideCompleted(state))
    case 'resetUnitboard':
      return settle(port, resetUnitboard(ctx, state))
    case 'resetAll':
      if (!action.cancel) settle(port, resetAll(ctx, state))
      return
    case 'favorite': {
      const next = toggleFavorite(ctx.cat, port.favorites, action.uid)
      if (next) {
        port.favorites = next
        port.savedFavorites = serializeFavorites(next)
      }
      return
    }
    case 'complete':
      return settle(port, completeUnit(ctx, state, action.uid, action.amount))
    case 'group': {
      const level = parseInt(action.level, 10)
      const levels = new Map(action.levels)
      return settle(port, action.op === 'completeGroup' ? completeGroup(ctx, state, level, levels) : resetGroupCompleted(ctx, state, level, levels))
    }
    case 'command':
      return settle(port, processCommand(ctx, state, action.text))
    case 'preset':
      return settle(port, runPreset(ctx, state, parseInt(action.idx, 10)))
    case 'reload':
      throw new Error('reload is handled by the runner')
  }
}

function compare(seq: Sequence, legacy: LegacyRuntime, port: PortSide, legacyToastStart: number): void {
  const where = () =>
    `seed ${seq.seed} view ${seq.view}${seq.english ? ' en' : ''}\nboot save: ${seq.bootSave}\nboot favorites: ${seq.bootFavorites}\nactions: ${JSON.stringify(seq.actions)}`
  const check = (label: string, actual: unknown, expected: unknown) => {
    try {
      expect(actual, label).toEqual(expected)
    } catch (error) {
      throw new Error(`${label} mismatch after ${seq.actions.length} actions\n${where()}\n${(error as Error).message}`)
    }
  }
  check('nexusSaveData', port.saved, legacy.storage.get('nexusSaveData'))
  check('nexusFavorites', port.savedFavorites, legacy.storage.get('nexusFavorites'))
  check('in-memory state', serializeSaveData(port.state), legacyPayload(legacy))
  check('requirements', portRequirements(calculateBoardRequirements(cat, port.state.active, port.state.completed)), legacyRequirements(legacy))
  check(
    'toasts',
    port.toasts.map((toast) => [toast.message, toast.type]),
    legacy.toasts.slice(legacyToastStart),
  )
}

/** Per action type: runs, runs that changed the in-memory or stored state, toasts shown. */
type Stats = Map<Action['t'], { runs: number; changed: number; toasts: number }>

function fingerprint(port: PortSide): string {
  return `${serializeSaveData(port.state)}\n${port.saved}\n${port.savedFavorites}`
}

function runSequence(seed: number, view: NexusView, stats: Stats): void {
  const random = createRandom(seed * 7919 + (view === 'checklist' ? 1 : 0))
  const english = random.chance(0.1)
  const seq: Sequence = { seed, view, english, bootSave: randomSaveData(random), bootFavorites: randomFavorites(random), actions: [] }
  const storage: Record<string, string> = {}
  if (seq.bootSave !== undefined) storage.nexusSaveData = seq.bootSave
  if (seq.bootFavorites !== undefined) storage.nexusFavorites = seq.bootFavorites
  let legacy = bootLegacy(seq, storage)
  const translate = english ? (text: string) => legacy.i18n!.translate(text) : undefined
  const ctx = contextFor(view, translate)
  const englishPool = english ? englishNames(legacy) : []
  let port = bootPort(ctx, seq.bootSave, seq.bootFavorites)
  compare(seq, legacy, port, 0)

  for (let i = 0; i < ACTIONS; i++) {
    const action = randomAction(random, port, englishPool)
    seq.actions.push(action)
    const before = fingerprint(port)
    const toastStart = legacy.toasts.length
    if (action.t === 'reload') {
      legacy = bootLegacy(seq, Object.fromEntries(legacy.storage))
      port = bootPort(ctx, port.saved, port.savedFavorites)
      compare(seq, legacy, port, 0)
    } else {
      port.toasts = []
      applyLegacy(legacy, action)
      applyPort(port, action)
      compare(seq, legacy, port, toastStart)
    }
    const entry = stats.get(action.t) ?? { runs: 0, changed: 0, toasts: 0 }
    entry.runs++
    if (fingerprint(port) !== before) entry.changed++
    entry.toasts += port.toasts.length
    stats.set(action.t, entry)
  }
}

/** Sequences per test, so progress shows and no single test runs for minutes. */
const CHUNK = 20

describe('nexus domain fuzz against the legacy code', () => {
  for (const view of ['unitboard', 'checklist'] as const) {
    describe(`${view} view`, () => {
      const stats: Stats = new Map()
      for (let start = 0; start < SEQUENCES; start += CHUNK) {
        const end = Math.min(SEQUENCES, start + CHUNK)
        it(`sequences ${SEED_BASE + start}..${SEED_BASE + end - 1} × ${ACTIONS} actions`, () => {
          for (let s = start; s < end; s++) runSequence(SEED_BASE + s, view, stats)
        }, 120_000)
      }

      // Guards against a vacuous fuzz: every action type ran and (except reload) changed state.
      it('exercised every action type', () => {
        const kinds: Action['t'][] = ['toggleUnit', 'stepKey', 'stepHold', 'setQty', 'selectAll', 'cartRow', 'cartBulk', 'cartTab', 'hideCompleted', 'resetUnitboard', 'resetAll', 'favorite', 'complete', 'group', 'command', 'preset', 'reload']
        const summary = Object.fromEntries(kinds.map((kind) => [kind, stats.get(kind) ?? { runs: 0, changed: 0, toasts: 0 }]))
        // FUZZ_REPORT=<file> appends the per-action statistics (console output of passing tests is hidden).
        if (process.env.FUZZ_REPORT) fs.appendFileSync(process.env.FUZZ_REPORT, `${JSON.stringify({ view, seed: SEED_BASE, sequences: SEQUENCES, actions: ACTIONS, summary })}\n`)
        for (const kind of kinds) {
          expect(summary[kind]!.runs, kind).toBeGreaterThan(0)
          if (kind !== 'reload') expect(summary[kind]!.changed, kind).toBeGreaterThan(0)
        }
        for (const kind of ['command', 'group', 'resetUnitboard'] as const) expect(summary[kind]!.toasts, kind).toBeGreaterThan(0)
      })
    })
  }
})
