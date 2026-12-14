/**
 * Legacy quirks the port keeps on purpose (maps-nexusLogic.md §15 and the ones found while
 * porting). Each test runs the legacy code too, so a quirk is pinned as legacy behaviour, not
 * as the port's own output.
 */
import { describe, expect, it } from 'vitest'
import { fromLegacy, loadLegacyNexus, type LegacyRuntime } from '../legacy/harness'
import {
  cat,
  contextFor,
  legacyPayload,
  legacyRequirements,
  legacyRequirementsOf,
  portRequirements,
  seedLegacy,
  setLegacyRestoreLevels,
} from './nexus-support'
import { parseFavorites, parseSaveData, serializeSaveData } from '~/domain/persistence'
import { getPresetBook, getPresetCommandTargets, runPreset } from '~/domain/presets'
import { applyCompletedUnit, getCompletedRecipeReadyQty, resetGroupCompleted } from '~/domain/progress'
import { calculateBoardRequirements } from '~/domain/requirements'
import { reconcile } from '~/domain/reconcile'
import { findUnitFlexible, processCommand } from '~/domain/search'
import { pauseCartUnit, resetUnitboard, restorePausedUnit, restoreUnit, switchCartTab, toggleUnitSelection } from '~/domain/selection'
import { cloneState, createEmptyState, type NexusState } from '~/domain/state'
import { COSTBOARD_COMPLETION_ID_SET, getCostboardAtomRawName, type NexusView } from '~/domain/system'

const runtimes = new Map<NexusView, LegacyRuntime>()
const legacyIn = (view: NexusView = 'unitboard') => {
  if (!runtimes.has(view)) runtimes.set(view, loadLegacyNexus({ view, timers: 'fake' }))
  return runtimes.get(view)!
}

function stateOf(parts: { active?: [string, number][]; paused?: [string, number][]; completed?: [string, number][]; completedTargets?: [string, number][] }): NexusState {
  const state = createEmptyState()
  parts.active?.forEach(([uid, qty]) => state.active.set(uid, qty))
  parts.paused?.forEach(([uid, qty]) => state.paused.set(uid, qty))
  parts.completed?.forEach(([uid, qty]) => state.completed.set(uid, qty))
  parts.completedTargets?.forEach(([uid, qty]) => state.completedTargets.set(uid, qty))
  return state
}

/** Requirements of `state` on both sides; they must agree. */
function requirementsOf(state: NexusState, legacy = legacyIn()) {
  seedLegacy(legacy, state)
  const port = portRequirements(calculateBoardRequirements(cat, state.active, state.completed))
  expect(port).toEqual(legacyRequirements(legacy))
  return { reqMap: new Map(port.reqMap), baseMap: new Map(port.baseMap), autoCostReq: port.autoCostReq }
}

/** Runs the legacy pipeline on its seeded state, the port's reconcile on `state`, and compares. */
function settleBoth(legacy: LegacyRuntime, state: NexusState, view: NexusView = 'unitboard') {
  legacy.nx.debouncedUpdateAllPanels()
  legacy.flush()
  reconcile(contextFor(view), state)
  expect(serializeSaveData(state)).toBe(legacyPayload(legacy))
}

describe('legacy quirks kept by the port', () => {
  it('merged-target children not reduced', () => {
    // 노바 is selected and also an ingredient of 특공대레이너: completing it lowers its own need only.
    const merged = { active: [['특공대레이너', 1], ['노바', 1]] as [string, number][] }
    const before = requirementsOf(stateOf(merged))
    const after = requirementsOf(stateOf({ ...merged, completed: [['노바', 1]] }))
    expect(after.reqMap.get('노바')).toBe(before.reqMap.get('노바')! - 1)
    expect(after.reqMap.get('스투코프')).toBe(before.reqMap.get('스투코프'))
    // Not merged: the same completion does reduce the children.
    const plain = requirementsOf(stateOf({ active: [['노바', 2]], completed: [['노바', 1]] }))
    expect(plain.reqMap.get('스투코프')).toBe(requirementsOf(stateOf({ active: [['노바', 2]] })).reqMap.get('스투코프')! / 2)
  })

  it('tools consumed per craft', () => {
    // 말라쉬 needs its tool 드라켄레이저천공기 once, but each completed craft consumes one.
    const state = stateOf({ active: [['말라쉬', 3]] })
    expect(requirementsOf(state).baseMap.get('드라켄레이저천공기')).toBe(1)
    state.completed.set('드라켄레이저천공기', 1)
    for (const id of calculateBoardRequirements(cat, state.active, new Map()).baseMap.keys()) if (id !== '말라쉬' && id !== '드라켄레이저천공기') state.completed.set(id, 99)
    const legacy = legacyIn()
    seedLegacy(legacy, state)
    const lcalc = legacy.nx.eval('(_boardRequirementsCache.clear(), calculateBoardRequirements())')
    expect(applyCompletedUnit(contextFor('unitboard'), state, '말라쉬', 2, calculateBoardRequirements(cat, state.active, state.completed))).toBe(legacy.checklist.applyCompletedUnit('말라쉬', 2, lcalc))
    expect(serializeSaveData(state)).toBe(legacyPayload(legacy))
    // Two crafts took the single tool (1 − 2, deleted at 0).
    expect(state.completed.has('드라켄레이저천공기')).toBe(false)
  })

  it('auto-cost double counting', () => {
    // 타이커스핀들레이 costs 자동포탑 5; autoCostReq counts it at every level of the tree.
    const { reqMap, autoCostReq } = requirementsOf(stateOf({ active: [['타이커스핀들레이', 1]] }))
    expect(reqMap.get('자동포탑')).toBe(5)
    expect(autoCostReq['자동포탑']).toBe(10)
  })

  it('zero entries in reqMap', () => {
    const { reqMap, baseMap } = requirementsOf(stateOf({ active: [['노바', 1]], completed: [['혼종파멸자', 1]] }))
    expect(reqMap.has('혼종파멸자')).toBe(true)
    expect(reqMap.get('혼종파멸자')).toBe(0)
    expect(baseMap.get('혼종파멸자')).toBe(1)
  })

  it('restricted units surviving hydration', () => {
    const raw = JSON.stringify({ active: [['데하카고치', 1], ['나루드', 1]], paused: [['데하카의오른팔', 1]] })
    const legacy = loadLegacyNexus({ storage: { nexusSaveData: raw } })
    const ctx = contextFor('unitboard')
    const state = parseSaveData(ctx, raw)
    reconcile(ctx, state)
    expect(serializeSaveData(state)).toBe(legacy.storage.get('nexusSaveData'))
    expect(state.active.has('데하카고치')).toBe(true)
    expect(state.paused.has('데하카의오른팔')).toBe(true)
    // ...but the user cannot select or deselect them any more.
    expect(toggleUnitSelection(ctx, state, '데하카고치', 1).commit).toBe(false)
  })

  it('loss on restore from paused', () => {
    // A restricted unit in paused (old save) is deleted by 복구 and not selected.
    const legacy = legacyIn()
    const state = stateOf({ paused: [['데하카의오른팔', 1], ['땅굴파괴자', 2]] })
    seedLegacy(legacy, state)
    legacy.click({ action: 'restorePausedUnit', uid: '데하카의오른팔' })
    expect(restorePausedUnit(contextFor('unitboard'), state, '데하카의오른팔').commit).toBe(true)
    settleBoth(legacy, state)
    expect(state.paused.has('데하카의오른팔') || state.active.has('데하카의오른팔')).toBe(false)
  })

  it('pausing wiping progress', () => {
    const legacy = legacyIn()
    const progress: [string, number][] = [['스투코프', 2], ['혼종파멸자', 1]]
    for (const retained of [false, true]) {
      const state = stateOf({ active: [['노바', 1]], completed: progress })
      if (retained) state.retained.set('스투코프', 2)
      seedLegacy(legacy, state)
      legacy.click({ action: 'pauseCartItem', uid: '노바' })
      pauseCartUnit(contextFor('unitboard'), state, '노바')
      settleBoth(legacy, state)
      // Nothing needs the materials once 노바 is paused, so the clamp drops unretained progress.
      expect(state.completed.get('스투코프')).toBe(retained ? 2 : undefined)
      expect(state.completed.has('혼종파멸자')).toBe(false)
    }
  })

  it('silent partial command failure', () => {
    const command = '불새케리건*5/  /나루드*0/땅굴파괴자*99/황제의증인*3/고치/없는유닛'
    const legacy = legacyIn()
    seedLegacy(legacy, createEmptyState())
    const toasts = legacy.toasts.length
    legacy.nx.processCommand(command)
    const state = createEmptyState()
    const result = processCommand(contextFor('unitboard'), state, command)
    expect(serializeSaveData(state)).toBe(legacyPayload(legacy))
    expect(Object.fromEntries(state.active)).toEqual({ 불새케리건: 1, 나루드: 1, 땅굴파괴자: 16, 황제의증인: 2 })
    expect(result.toast).toBeNull()
    expect(legacy.toasts.length).toBe(toasts)
    expect(result.notFound).toBe(1)
    expect(result.restricted).toBe(1)
  })

  it('노바 resolving to 비밀작전노바', () => {
    const legacy = legacyIn()
    const cases = { 노바: '비밀작전노바', 케리건: '원시케리건', 테사다르: '태사다르', 고치: '데하카고치', ares: null }
    for (const [query, expected] of Object.entries(cases)) {
      expect(findUnitFlexible(cat, query)?.id ?? null, query).toBe(expected)
      expect(legacy.nx.findUnitFlexible(query)?.id ?? null, query).toBe(expected)
    }
  })

  it('+10 being a no-op', () => {
    const legacy = legacyIn('checklist')
    const state = stateOf({ active: [['짐레이너', 2]] })
    seedLegacy(legacy, state)
    const before = serializeSaveData(state)
    const lcalc = legacy.nx.eval('(_boardRequirementsCache.clear(), calculateBoardRequirements())')
    expect(legacy.checklist.applyCompletedUnit('죽음의머리', 10, lcalc)).toBe(0)
    expect(applyCompletedUnit(contextFor('checklist'), state, '죽음의머리', 10, calculateBoardRequirements(cat, state.active, state.completed))).toBe(0)
    expect(serializeSaveData(state)).toBe(before)
    expect(legacyPayload(legacy)).toBe(before)
  })

  it('locale-dependent sorting', () => {
    // Unit lists compare names with the runtime's default locale (as legacy does); only the
    // final-goal presets pin 'ko'. Latin names such as ARES move with the locale.
    expect(Math.sign('ARES'.localeCompare('가', 'ko'))).not.toBe(Math.sign('ARES'.localeCompare('가', 'en')))
    const legacy = legacyIn()
    const units = cat.unitList
    const sortedPort = [...units].sort(cat.compareForDisplay).map((unit) => unit.id)
    const sortedLegacy = fromLegacy([...legacy.nx.unitMap.values()].sort(legacy.nx.compareUnitForDisplay).map((unit: { id: string }) => unit.id))
    expect(sortedPort).toEqual(sortedLegacy)
    expect(getPresetBook(cat).presets.map((preset) => preset.command)).toEqual(fromLegacy(legacy.nx.PRESETS.map((preset: { command: string }) => preset.command)))
  })

  it('the ARES raw key', () => {
    // The unit id is 'ares'; the cost board keys the raw name 'ARES'.
    expect(getCostboardAtomRawName('ares')).toBe('ARES')
    const legacy = loadLegacyNexus({ storage: { nexusFavorites: '["ARES","ares"]', nexusSaveData: JSON.stringify({ completed: [['ARES', 3]], active: [['짐레이너', 1]] }) } })
    const { favorites } = parseFavorites(cat, '["ARES","ares"]')
    expect([...favorites]).toEqual(fromLegacy([...legacy.nx.eval('_favorites')]))
    expect([...favorites]).toEqual(['ares'])
    const state = parseSaveData(contextFor('unitboard'), JSON.stringify({ completed: [['ARES', 3]], active: [['짐레이너', 1]] }))
    reconcile(contextFor('unitboard'), state)
    expect(serializeSaveData(state)).toBe(legacy.storage.get('nexusSaveData'))
  })

  it('re-selected completed target is dropped at save', () => {
    const legacy = legacyIn()
    const state = stateOf({ completedTargets: [['땅굴파괴자', 2]] })
    seedLegacy(legacy, state)
    legacy.click({ action: 'toggleUnit', uid: '땅굴파괴자' })
    expect(legacy.nx.activeUnits.has('땅굴파괴자')).toBe(true)
    toggleUnitSelection(contextFor('unitboard'), state, '땅굴파괴자', 1)
    expect(state.active.has('땅굴파괴자')).toBe(true)
    settleBoth(legacy, state)
    expect(state.active.has('땅굴파괴자')).toBe(false)
  })

  it('restoring a completed target consumes its recipe progress again', () => {
    const legacy = legacyIn()
    const state = stateOf({ completedTargets: [['노바', 1]], completed: [['스투코프', 2], ['혼종파멸자', 1]] })
    state.retained.set('스투코프', 2)
    state.retained.set('혼종파멸자', 1)
    seedLegacy(legacy, state)
    legacy.click({ action: 'restoreUnit', uid: '노바' })
    restoreUnit(contextFor('unitboard'), state, '노바')
    settleBoth(legacy, state)
    expect(state.active.get('노바')).toBe(1)
    expect(state.completed.size).toBe(0)
  })

  it('a card click drops the paused qty', () => {
    const legacy = legacyIn()
    const state = stateOf({ paused: [['땅굴파괴자', 5]] })
    seedLegacy(legacy, state)
    legacy.click({ action: 'toggleUnit', uid: '땅굴파괴자' })
    toggleUnitSelection(contextFor('unitboard'), state, '땅굴파괴자', 1)
    settleBoth(legacy, state)
    expect(state.active.get('땅굴파괴자')).toBe(1)
    expect(state.paused.has('땅굴파괴자')).toBe(false)
  })

  it('a cart tab switch is saved with the next commit', () => {
    const legacy = loadLegacyNexus({ timers: 'fake' })
    const ctx = contextFor('unitboard')
    const state = parseSaveData(ctx, undefined)
    reconcile(ctx, state)
    const saved = legacy.storage.get('nexusSaveData')
    expect(serializeSaveData(state)).toBe(saved)
    legacy.click({ action: 'switchCartTab', tab: 'done' })
    legacy.flush()
    expect(switchCartTab(state, 'done').commit).toBe(false)
    expect(legacy.storage.get('nexusSaveData')).toBe(saved)
    legacy.click({ action: 'toggleUnit', uid: '땅굴파괴자' })
    legacy.flush()
    if (toggleUnitSelection(ctx, state, '땅굴파괴자', 1).commit) reconcile(ctx, state)
    expect(legacy.storage.get('nexusSaveData')).toBe(serializeSaveData(state))
    expect(state.cartTab).toBe('done')
  })

  it('도우미 counts as ready and is kept only in the checklist view', () => {
    const state = stateOf({ active: [['광부', 1]], completed: [['타우렌화장실', 1], ['도우미', 1]] })
    for (const view of ['unitboard', 'checklist'] as const) {
      const legacy = legacyIn(view)
      const ctx = contextFor(view)
      for (const completed of [state.completed, new Map([['타우렌화장실', 1]])]) {
        const draft = cloneState(state)
        draft.completed.clear()
        completed.forEach((qty, uid) => draft.completed.set(uid, qty))
        seedLegacy(legacy, draft)
        expect(getCompletedRecipeReadyQty(ctx, draft, '광부'), view).toBe(legacy.nx.getCompletedRecipeReadyQty('광부'))
      }
      expect(getCompletedRecipeReadyQty(ctx, stateOf({ completed: [['타우렌화장실', 1]] }), '광부'), view).toBe(view === 'checklist' ? 1 : 0)
      const draft = cloneState(state)
      seedLegacy(legacy, draft)
      const lcalc = legacy.nx.eval('(_boardRequirementsCache.clear(), calculateBoardRequirements())')
      legacy.checklist.applyCompletedUnit('광부', undefined, lcalc)
      applyCompletedUnit(ctx, draft, '광부', undefined, calculateBoardRequirements(cat, draft.active, draft.completed))
      expect(serializeSaveData(draft), view).toBe(legacyPayload(legacy))
      expect(draft.completed.has('도우미'), view).toBe(view === 'checklist')
    }
  })

  it('resetGroup(5) clears presetUsed, then the sync marks presets in the cart again', () => {
    const legacy = legacyIn('checklist')
    const ctx = contextFor('checklist')
    const book = getPresetBook(cat)
    const state = createEmptyState()
    runPreset(ctx, state, 3)
    getPresetCommandTargets(cat, book.presets[3]!).forEach((qty, uid) => {
      state.active.delete(uid)
      state.completedTargets.set(uid, qty)
    })
    state.presetUsed.set(0, true)
    reconcile(ctx, state)
    seedLegacy(legacy, state)
    setLegacyRestoreLevels(legacy, [['땅굴파괴자', 5]])
    legacy.click({ action: 'resetGroup', level: '5' })
    const result = resetGroupCompleted(ctx, state, 5, new Map([['땅굴파괴자', 5]]))
    settleBoth(legacy, state, 'checklist')
    expect(result.toast?.message).toBe(legacy.toasts.at(-1)?.[0])
    expect([...state.presetUsed]).toEqual([[3, true]])
  })

  it('atom-not-unit branches are dead: every completion atom is a unit', () => {
    const legacy = legacyIn()
    for (const id of COSTBOARD_COMPLETION_ID_SET) {
      expect(cat.has(id), id).toBe(true)
      expect(legacy.nx.unitMap.has(id), id).toBe(true)
    }
    expect(fromLegacy([...legacy.nx.COSTBOARD_COMPLETION_ID_SET]).sort()).toEqual([...COSTBOARD_COMPLETION_ID_SET].sort())
  })

  it('resetUnitboard retains progress so the clamp keeps it', () => {
    const legacy = legacyIn()
    const state = stateOf({ active: [['노바', 1]], completed: [['스투코프', 2]] })
    seedLegacy(legacy, state)
    legacy.click({ action: 'resetUnitboard' })
    const result = resetUnitboard(contextFor('unitboard'), state)
    settleBoth(legacy, state)
    expect(result.toast?.message).toBe(legacy.toasts.at(-1)?.[0])
    expect(state.completed.get('스투코프')).toBe(2)
  })
})

describe('deliberate deviations, pinned against legacy', () => {
  it('reconcile returns the requirements after sanitize; legacy draws the pre-sanitize ones', () => {
    // A preset re-selects a completed target: legacy renders with it, then its save drops it.
    const legacy = legacyIn()
    const ctx = contextFor('unitboard')
    const state = stateOf({ completedTargets: [['땅굴파괴자', 2]] })
    seedLegacy(legacy, state)
    legacy.click({ action: 'runPreset', presetIdx: '3' })
    legacy.flush()
    runPreset(ctx, state, 3)
    const calc = reconcile(ctx, state)
    expect(serializeSaveData(state)).toBe(legacyPayload(legacy))
    const drawn = legacyRequirementsOf(legacy.nx.eval('_lastCalcResult'))
    expect(new Map(drawn.baseMap).get('땅굴파괴자')).toBe(8)
    expect(calc.baseMap.has('땅굴파괴자')).toBe(false)
    expect(portRequirements(calc)).toEqual(legacyRequirements(legacy))
  })

  it('requirements are not served from a cache keyed by the sorted selection', () => {
    // Legacy caches by sorted entries: the same targets selected in another order hit the
    // cached result, with Map orders of the first selection order.
    const legacy = loadLegacyNexus()
    seedLegacy(legacy, stateOf({ active: [['노바', 1], ['아몬', 1]] }))
    legacy.nx.eval('_boardRequirementsCache.clear(); calculateBoardRequirements()')
    const reordered = stateOf({ active: [['아몬', 1], ['노바', 1]] })
    seedLegacy(legacy, reordered)
    const cached = legacyRequirementsOf(legacy.nx.eval('calculateBoardRequirements()'))
    const fresh = legacyRequirements(legacy)
    expect(cached.reqMap).not.toEqual(fresh.reqMap)
    expect(new Map(cached.reqMap)).toEqual(new Map(fresh.reqMap))
    // The port always returns what a fresh legacy calculation gives for the current order.
    expect(portRequirements(calculateBoardRequirements(cat, reordered.active, reordered.completed))).toEqual(fresh)
  })
})
