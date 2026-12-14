import { describe, expect, it } from 'vitest'
import { fromLegacy, loadLegacyNexus, type LegacyRuntime } from '../../tests/legacy/harness'
import {
  cat,
  contextFor,
  createRandom,
  legacyPayload,
  pickUid,
  randomRestoreLevels,
  randomState,
  seedLegacy,
  setLegacyRestoreLevels,
} from '../../tests/unit/nexus-support'
import { serializeSaveData } from './persistence'
import {
  applyCompletedUnit,
  clampCompletedUnits,
  completeGroupSignature,
  getCompletedRecipeReadyQty,
  getGroupActionCounts,
  getGroupCompletionIds,
  getGroupRestoreIds,
  getUnitCompletionState,
  pruneRetained,
  resetCompletedMaterialsByLevel,
} from './progress'
import { calculateBoardRequirements } from './requirements'
import { cloneState } from './state'
import { AUTO_COST_SLOT_IDS, type NexusView } from './system'

const VIEWS: NexusView[] = ['unitboard', 'checklist']
const runtimes = new Map(VIEWS.map((view) => [view, loadLegacyNexus({ view, timers: 'fake' })]))
const legacyOf = (view: NexusView) => runtimes.get(view)!

/** Legacy requirements object (VM realm), computed fresh for the seeded state. */
const legacyCalc = (legacy: LegacyRuntime) => legacy.nx.eval('(_boardRequirementsCache.clear(), calculateBoardRequirements())')

describe('clamp and retained pruning parity', () => {
  it('clampCompletedUnits matches legacy on random raw states', () => {
    const legacy = legacyOf('unitboard')
    const ctx = contextFor('unitboard')
    const random = createRandom(1)
    let changedCount = 0
    for (let i = 0; i < 300; i++) {
      const state = randomState(random, { junk: i % 3 === 0 })
      seedLegacy(legacy, state)
      const legacyChanged = legacy.nx.clampCompletedUnits(legacyCalc(legacy))
      const changed = clampCompletedUnits(ctx, state, calculateBoardRequirements(cat, state.active, state.completed))
      expect(changed, `#${i}`).toBe(legacyChanged)
      expect(serializeSaveData(state), `#${i}`).toBe(legacyPayload(legacy))
      if (changed) changedCount++
    }
    expect(changedCount).toBeGreaterThan(50)
  })

  it('pruneRetained matches pruneSelectionResetRetainedCompleted', () => {
    const legacy = legacyOf('unitboard')
    const random = createRandom(2)
    for (let i = 0; i < 200; i++) {
      const state = randomState(random, { junk: i % 2 === 0 })
      state.completed.forEach((qty, uid) => random.chance(0.5) && state.retained.set(uid, qty + random.int(-2, 2)))
      seedLegacy(legacy, state)
      legacy.nx.pruneSelectionResetRetainedCompleted()
      pruneRetained(state)
      expect(serializeSaveData(state), `#${i}`).toBe(legacyPayload(legacy))
    }
  })
})

describe('completion parity with nexus/checklist.js', () => {
  it('getUnitCompletionState matches for every relevant id', () => {
    const legacy = legacyOf('checklist')
    const ctx = contextFor('checklist')
    const random = createRandom(3)
    for (let i = 0; i < 150; i++) {
      const state = randomState(random)
      seedLegacy(legacy, state)
      const calc = calculateBoardRequirements(cat, state.active, state.completed)
      const lcalc = legacyCalc(legacy)
      const ids = new Set([...state.active.keys(), ...state.completed.keys(), ...calc.reqMap.keys(), ...calc.baseMap.keys(), ...AUTO_COST_SLOT_IDS, pickUid(random, state)])
      for (const uid of ids) {
        const { baseMap: _baseMap, ...expected } = fromLegacy(legacy.checklist.getUnitCompletionState(uid, lcalc))
        expect(getUnitCompletionState(ctx, state, uid, calc), `#${i} ${uid}`).toEqual(expected)
      }
    }
  })

  for (const view of VIEWS) {
    it(`applyCompletedUnit matches in ${view} view for all, +1, +10 and odd amounts`, () => {
      const legacy = legacyOf(view)
      const ctx = contextFor(view)
      const random = createRandom(view === 'checklist' ? 4 : 5)
      let processedTotal = 0
      for (let i = 0; i < 250; i++) {
        const state = randomState(random)
        const calc = calculateBoardRequirements(cat, state.active, state.completed)
        const candidates = [...calc.reqMap.keys(), ...state.active.keys(), ...AUTO_COST_SLOT_IDS, '도우미']
        const uid = random.chance(0.9) && candidates.length ? random.pick(candidates) : pickUid(random, state)
        const amount = random.pick([undefined, undefined, 1, 10, 3, 0, -1, Number.NaN, 2.5, 100])
        seedLegacy(legacy, state)
        const expected = legacy.checklist.applyCompletedUnit(uid, amount, legacyCalc(legacy))
        const processed = applyCompletedUnit(ctx, state, uid, amount, calc)
        expect(processed, `#${i} ${uid} ${amount}`).toBe(expected)
        expect(serializeSaveData(state), `#${i} ${uid} ${amount}`).toBe(legacyPayload(legacy))
        processedTotal += processed
      }
      expect(processedTotal).toBeGreaterThan(100)
    })

    it(`getCompletedRecipeReadyQty matches in ${view} view`, () => {
      const legacy = legacyOf(view)
      const ctx = contextFor(view)
      const random = createRandom(view === 'checklist' ? 6 : 7)
      let ready = 0
      for (let i = 0; i < 120; i++) {
        const state = randomState(random)
        // Plenty of completed materials so that recipes become ready.
        calculateBoardRequirements(cat, state.active, new Map()).baseMap.forEach((need, uid) => random.chance(0.6) && state.completed.set(uid, need))
        if (random.chance(0.5)) state.completed.set('도우미', random.int(0, 2))
        seedLegacy(legacy, state)
        const ids = new Set([...state.active.keys(), ...calculateBoardRequirements(cat, state.active, new Map()).baseMap.keys(), '말라쉬', '데하카고치', pickUid(random, state)])
        for (const uid of ids) {
          for (const maxQty of [1, 4, 0, -1, 2.5]) {
            const qty = getCompletedRecipeReadyQty(ctx, state, uid, maxQty)
            expect(qty, `#${i} ${uid} ${maxQty}`).toBe(legacy.nx.getCompletedRecipeReadyQty(uid, maxQty))
            ready += qty
          }
        }
      }
      expect(ready).toBeGreaterThan(100)
    })
  }
})

describe('group parity with restore levels', () => {
  it('getGroupRestoreIds, getGroupCompletionIds and resetCompletedMaterialsByLevel match', () => {
    const legacy = legacyOf('checklist')
    const ctx = contextFor('checklist')
    const random = createRandom(8)
    let restored = 0
    for (let i = 0; i < 200; i++) {
      const state = randomState(random)
      const levels = randomRestoreLevels(random, cat, state)
      const restoreLevels = new Map(levels)
      for (const level of [1, 2, 3, 4, 5, 6]) {
        seedLegacy(legacy, state)
        setLegacyRestoreLevels(legacy, levels)
        const label = `#${i} level ${level}`
        expect([...getGroupRestoreIds(ctx, state, level, restoreLevels)], label).toEqual(fromLegacy([...legacy.nx.getGroupRestoreIds(level)]))
        expect(getGroupCompletionIds(ctx, level, restoreLevels), label).toEqual(fromLegacy(legacy.checklist.getGroupCompletionIds(level)))
        if (level < 5) {
          const draft = cloneState(state)
          resetCompletedMaterialsByLevel(ctx, draft, level, restoreLevels)
          legacy.nx.resetCompletedMaterialsByLevel(level)
          expect(serializeSaveData(draft), label).toBe(legacyPayload(legacy))
          if (serializeSaveData(draft) !== serializeSaveData(state)) restored++
        }
      }
    }
    expect(restored).toBeGreaterThan(50)
  })

  it('getGroupActionCounts matches the counts on the legacy group buttons', () => {
    const legacy = legacyOf('checklist')
    const ctx = contextFor('checklist')
    const buttons = [2, 3, 4, 5].flatMap((level) =>
      ['completeGroup', 'resetGroup'].map((action) => ({ dataset: { action, level: String(level) }, disabled: false, title: '' })),
    )
    legacy.stubQueryAll('.grp-title-actions [data-level]', buttons)
    const countOf = (title: string) => Number(/(?:완료|복구) 대상 (\d+)종/.exec(title)?.[1] ?? 0)
    const random = createRandom(9)
    try {
      for (let i = 0; i < 150; i++) {
        const state = randomState(random)
        const levels = randomRestoreLevels(random, cat, state)
        seedLegacy(legacy, state)
        setLegacyRestoreLevels(legacy, levels)
        legacy.nx.eval('_boardRequirementsCache.clear()')
        legacy.checklist.updateGroupActionButtons()
        const calc = calculateBoardRequirements(cat, state.active, state.completed)
        for (const button of buttons) {
          const level = Number(button.dataset.level)
          const counts = getGroupActionCounts(ctx, state, calc, level, new Map(levels))
          const count = button.dataset.action === 'completeGroup' ? counts.complete : counts.restore
          expect(count, `#${i} ${button.dataset.action} ${level}`).toBe(countOf(button.title))
          expect(count === 0, `#${i} ${button.dataset.action} ${level} disabled`).toBe(button.disabled)
        }
      }
    } finally {
      legacy.stubQueryAll('.grp-title-actions [data-level]', [])
    }
  })

  it('completeGroupSignature is the string legacy compares between the two clicks', () => {
    const legacy = legacyOf('checklist')
    const random = createRandom(10)
    for (let i = 0; i < 50; i++) {
      const state = randomState(random)
      seedLegacy(legacy, state)
      expect(completeGroupSignature(state)).toBe(legacy.nx.eval('JSON.stringify([[...activeUnits], [...completedUnits], [...completedTargets]])'))
    }
  })
})
