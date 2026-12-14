import { describe, expect, it } from 'vitest'
import { loadLegacyNexus, type LegacyRuntime } from '../../tests/legacy/harness'
import { cat, contextFor, createRandom, legacyPayload, pickUid, randomState, seedLegacy, type Random } from '../../tests/unit/nexus-support'
import {
  deleteCompletedRecipe,
  releaseCompletedTarget,
  removeActiveUnitState,
  setActiveUnitQty,
  setPositiveMapValue,
  subtractCompletedUnitQty,
} from './mutations'
import { serializeSaveData } from './persistence'
import type { NexusState } from './state'

const QTYS: unknown[] = [1, 2, 3, 16, 17, 0, -1, '3', 'x', '', Number.NaN, 2.5, undefined, null, 99]

type Case = [label: string, legacyCall: (legacy: LegacyRuntime) => unknown, portCall: (state: NexusState) => unknown]

/** Runs both calls on the same seeded states; results and resulting states must match. */
function checkMutation(legacy: LegacyRuntime, seed: number, build: (state: NexusState, random: Random) => Case) {
  const random = createRandom(seed)
  for (let i = 0; i < 250; i++) {
    const state = randomState(random, { junk: i % 4 === 0 })
    const [label, legacyCall, portCall] = build(state, random)
    seedLegacy(legacy, state)
    const expected = legacyCall(legacy)
    expect(portCall(state), `#${i} ${label}`).toEqual(expected)
    expect(serializeSaveData(state), `#${i} ${label}`).toBe(legacyPayload(legacy))
  }
}

/** Passes a value into the legacy realm for nx.eval calls. */
function share(legacy: LegacyRuntime, value: unknown): string {
  ;(legacy.context as any).__value = value
  return 'window.__value'
}

describe.each(['unitboard', 'checklist'] as const)('state mutations parity in %s view', (view) => {
  const legacy = loadLegacyNexus({ view })
  const ctx = contextFor(view)

  it('setActiveUnitQty, with and without add', () => {
    checkMutation(legacy, 71, (state, random) => {
      const uid = pickUid(random, state)
      const qty = random.pick(QTYS)
      const add = random.chance(0.5)
      return [`${uid} ${String(qty)} add ${add}`, (l) => l.nx.setActiveUnitQty(uid, qty, { add }), (s) => setActiveUnitQty(cat, s, uid, qty, { add })]
    })
  })

  it('setPositiveMapValue', () => {
    checkMutation(legacy, 72, (state, random) => {
      const uid = pickUid(random, state)
      const qty = random.pick(QTYS)
      return [`${uid} ${String(qty)}`, (l) => l.nx.eval(`setPositiveMapValue(pausedUnits, ${JSON.stringify(uid)}, ${share(l, qty)})`), (s) => setPositiveMapValue(cat, s.paused, uid, qty)]
    })
  })

  it('subtractCompletedUnitQty', () => {
    checkMutation(legacy, 73, (state, random) => {
      const uid = state.completed.size && random.chance(0.8) ? random.pick([...state.completed.keys()]) : pickUid(random, state)
      const qty = random.pick(QTYS)
      return [`${uid} ${String(qty)}`, (l) => l.nx.eval(`subtractCompletedUnitQty(${JSON.stringify(uid)}, ${share(l, qty)})`), (s) => subtractCompletedUnitQty(s, uid, qty)]
    })
  })

  it('deleteCompletedRecipe (도우미 is skipped in checklist view)', () => {
    checkMutation(legacy, 74, (state, random) => {
      const uid = random.chance(0.3) ? random.pick(['광부', '오벨리스크', '말라쉬']) : pickUid(random, state)
      if (random.chance(0.5)) state.completed.set('도우미', 2)
      if (uid === '말라쉬') state.completed.set('드라켄레이저천공기', random.int(1, 3))
      const qty = random.pick(QTYS)
      return [`${uid} ${String(qty)}`, (l) => l.nx.deleteCompletedRecipe(uid, qty), (s) => deleteCompletedRecipe(ctx, s, uid, qty)]
    })
  })

  it('removeActiveUnitState, with the default and explicit quantities', () => {
    checkMutation(legacy, 75, (state, random) => {
      const uid = state.active.size && random.chance(0.8) ? random.pick([...state.active.keys()]) : pickUid(random, state)
      const qty = random.chance(0.5) ? random.int(1, 4) : undefined
      return [
        `${uid} ${qty ?? 'default'}`,
        (l) => (qty === undefined ? l.nx.removeActiveUnitState(uid) : l.nx.removeActiveUnitState(uid, qty)),
        (s) => (qty === undefined ? removeActiveUnitState(ctx, s, uid) : removeActiveUnitState(ctx, s, uid, qty)),
      ]
    })
  })

  it('releaseCompletedTarget, restoring to the selection or not', () => {
    checkMutation(legacy, 76, (state, random) => {
      const uid = state.completedTargets.size && random.chance(0.8) ? random.pick([...state.completedTargets.keys()]) : pickUid(random, state)
      const restoreToActive = random.chance(0.5)
      return [`${uid} ${restoreToActive}`, (l) => l.nx.releaseCompletedTarget(uid, { restoreToActive }), (s) => releaseCompletedTarget(ctx, s, uid, { restoreToActive })]
    })
  })
})
